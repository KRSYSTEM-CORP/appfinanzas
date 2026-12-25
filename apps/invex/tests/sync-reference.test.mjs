import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/sync-reference.mjs", import.meta.url));

test("sincroniza solo archivos de Invex y conserva cambios locales", () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "invex-sync-test-"));
  const repo = path.join(temporary, "repo");
  const destination = path.join(temporary, "reference");
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  try {
    mkdirSync(path.join(repo, "apps/invex"), { recursive: true });
    mkdirSync(path.join(destination, "apps/invex"), { recursive: true });
    git("init", "-b", "main");
    git("config", "user.email", "test@example.invalid");
    git("config", "user.name", "Invex test");
    const file = path.join(repo, "apps/invex/demo.txt");
    writeFileSync(file, "antes");
    writeFileSync(path.join(repo, "apps/invex/retirado.txt"), "anterior");
    writeFileSync(path.join(repo, "apps/invex/.env.secret"), "no copiar");
    git("add", ".");
    git("commit", "-m", "base");
    const old = git("rev-parse", "HEAD");
    writeFileSync(path.join(destination, "VERSION.md"), "Commit publicado: " + old + "\n");
    writeFileSync(path.join(destination, "apps/invex/demo.txt"), "cambio local");
    writeFileSync(path.join(destination, "apps/invex/retirado.txt"), "anterior");
    writeFileSync(file, "después");
    rmSync(path.join(repo, "apps/invex/retirado.txt"));
    writeFileSync(path.join(repo, "apps/invex/nuevo.txt"), "nuevo");
    writeFileSync(path.join(repo, "apps/invex/.env.secret"), "otro secreto");
    git("add", ".");
    git("commit", "-m", "cambio");
    const head = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", head);
    const run = (...args) => execFileSync(process.execPath, [script, destination, "kr-invex:" + head.slice(0, 12), ...args], { cwd: repo });
    run("--dry-run");
    assert.equal(readFileSync(path.join(destination, "apps/invex/demo.txt"), "utf8"), "cambio local");
    run();
    assert.equal(readFileSync(path.join(destination, "apps/invex/demo.txt"), "utf8"), "después");
    assert.equal(readFileSync(path.join(destination, "apps/invex/nuevo.txt"), "utf8"), "nuevo");
    assert.equal(existsSync(path.join(destination, "apps/invex/retirado.txt")), false);
    assert.equal(readFileSync(path.join(destination, "_archivo-anterior", "sincronizacion-" + head.slice(0, 12), "apps/invex/retirado.txt"), "utf8"), "anterior");
    assert.equal(readFileSync(path.join(destination, "_archivo-anterior", "sincronizacion-" + head.slice(0, 12), "apps/invex/demo.txt"), "utf8"), "cambio local");
    assert.equal(existsSync(path.join(destination, "apps/invex/.env.secret")), false);
    assert.match(readFileSync(path.join(destination, "VERSION.md"), "utf8"), new RegExp(head));
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
