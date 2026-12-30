// Only use with the disposable PostgreSQL service in invex-ci.yml.
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import pg from "pg";

if (process.env.INVEX_CI_DISPOSABLE !== "1") {
  throw new Error("Set INVEX_CI_DISPOSABLE=1 only for the disposable local CI service.");
}

const port = process.env.INVEX_CI_PG_PORT || "5432";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Invalid local PostgreSQL port.");
}
const base = `postgresql://postgres:invex_ci_only@127.0.0.1:${port}/`;
const suffix = randomBytes(6).toString("hex");
const template = `invex_ci_template_${suffix}`;
const cases = {
  "profile-rate-limit": `invex_profile_${suffix}_test`,
  "signed-dispatches": `invex_dispatch_test_${suffix}`,
  "manual-receipt-actions": `invex_manual_actions_test_${suffix}`,
  "manual-receipts": `invex_manual_test_${suffix}`,
  "product-catalog": `invex_catalog_test_${suffix}`,
  "access-appeal": "invex_admin_lifecycle_test_appeals",
  "signup-isolation": `invex_signup_test_${suffix}`,
  "company-lifecycle": `invex_admin_lifecycle_test_${suffix}`,
};
const found = readdirSync("tests").filter(name => name.endsWith(".integration.mjs")).sort();
const expected = Object.keys(cases).map(name => name + ".integration.mjs").sort();
if (JSON.stringify(found) !== JSON.stringify(expected)) {
  throw new Error("Update the CI database mapping for all INVEX integration suites.");
}

const admin = new pg.Client({ connectionString: base + "postgres" });
await admin.connect();
const created = [];
function run(args, env = {}) {
  const result = spawnSync(process.execPath, args, {
    stdio: "inherit", env: { ...process.env, ...env }, timeout: 240_000,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Command failed: ${args.join(" ")} (${result.error?.message || result.status})`);
  }
}
async function createDatabase(name, source) {
  // Names come exclusively from the fixed mapping above and the random hex suffix.
  await admin.query(`CREATE DATABASE "${name}"${source ? ` TEMPLATE "${source}"` : ""}`);
  created.push(name);
}
try {
  await admin.query(readFileSync("prisma/bootstrap/roles.sql", "utf8"));
  await createDatabase(template);
  run(["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    MIGRATION_DATABASE_URL: base + template,
  });

  const db = new pg.Client({ connectionString: base + template });
  await db.connect();
  try {
    const directories = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    const applied = await db.query(
      'SELECT migration_name, checksum, finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name'
    );
    if (applied.rows.length !== directories.length) throw new Error("Migration count differs from the repository.");
    for (const [index, name] of directories.entries()) {
      const row = applied.rows[index];
      const checksum = createHash("sha256").update(readFileSync(join("prisma/migrations", name, "migration.sql"))).digest("hex");
      if (row.migration_name !== name || !row.finished_at || row.checksum !== checksum) {
        throw new Error(`Migration not applied or checksum differs: ${name}`);
      }
    }
    console.log(`Verified ${directories.length} INVEX migrations.`);
  } finally {
    await db.end();
  }

  for (const [suite, database] of Object.entries(cases)) {
    await createDatabase(database, template);
    const url = base + database;
    console.log(`Running ${suite}`);
    run(["--experimental-strip-types", "--test", `tests/${suite}.integration.mjs`], {
      INVEX_TEST_DATABASE_URL: url,
      CATALOG_TEST_DATABASE_URL: url,
    });
  }
} finally {
  for (const name of created.reverse()) {
    await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
  await admin.end();
}
