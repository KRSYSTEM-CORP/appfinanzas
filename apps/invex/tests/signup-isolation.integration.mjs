// Runs real signup actions with PostgreSQL roles/RLS. Use only a disposable,
// fully migrated local invex_signup_test database.
import assert from "node:assert/strict";
import test from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const url = process.env.INVEX_TEST_DATABASE_URL;
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    !/^\/invex_signup_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname)) {
  throw new Error("Use exclusively a disposable local invex_signup_test database.");
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 12 }) });
const clients = new AsyncLocalStorage();
const require = createRequire(import.meta.url);
const ts = require("typescript");
const lib = join(dirname(dirname(fileURLToPath(import.meta.url))), "lib");
function compile(name) {
  const path = join(lib, name + ".ts");
  const js = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = new Module(path);
  mod.filename = path;
  mod.paths = Module._nodeModulePaths(dirname(path));
  mod._compile(js, path);
  return mod.exports;
}
function scoped(role, settings, fn) {
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE " + role);
    for (const [key, value] of settings) {
      await tx.$executeRaw`SELECT set_config(${key}, ${value}, true)`;
    }
    return fn(tx);
  }, { timeout: 20000, maxWait: 10000 });
}
const client = () => clients.getStore();
const forbidden = () => { throw new Error("No se permite reutilizar empresas anteriores"); };
const mocks = {
  "next/navigation": {},
  "next/cache": { revalidatePath() {} },
  "next/headers": {
    headers: async () => ({ get: () => "127.0.0.1" }),
    cookies: async () => ({
      get: (key) => client().cookies.get(key),
      set: (key, value) => client().cookies.set(key, { value }),
    }),
  },
  "@/lib/auth": {},
  "@/lib/password": { hashPassword: async () => "test-only-hash", PasswordCapacityError: class extends Error {} },
  "@/lib/rate-limit": { consumeRateLimit: async () => true, clearRateLimit: async () => {} },
  "@/lib/warehouse-idempotency": {},
  "@/lib/profile-ticket": {clearProfileTicket: forbidden, setProfileTicket: forbidden},
  "@/lib/product-intent": {},
  "@/lib/admin-auth": {},
  "@/lib/access-appeal-store": { AppealError: class extends Error {}, createAccessAppeal: forbidden },
  "@/lib/db-context": {
    withAuthUser: (email, fn) => scoped("invex_auth", [["app.user_email", email]], fn),
    withSignupContext: (ctx, fn) => scoped("invex_signup", [
      ...(ctx.email ? [["app.registration_email", ctx.email]] : []),
      ...(ctx.registrationId ? [["app.registration_id", ctx.registrationId]] : []),
      ...(ctx.companyId ? [["app.company_id", ctx.companyId]] : []),
    ], fn),
  },
  "@/lib/tenant": { withTenant: forbidden, withActiveTenant: forbidden, withExclusiveTenant: forbidden },
  "@/lib/approval-audit": {},
  "@/lib/email": { sendInvexVerificationCode: async (email, code) => { client().mail = { email, code }; return true; } },
  "@/lib/turnstile": { verifyInvexTurnstileToken: async () => true },
  "@/lib/guards": {},
};
const originalLoad = Module._load;
let actions;
try {
  Module._load = function (request, ...rest) {
    if (Object.hasOwn(mocks, request)) return mocks[request];
    if (["@/lib/company-contact", "@/lib/signup-challenge", "@/lib/signup-owner", "@/lib/access-appeal-policy"].includes(request)) {
      return compile(request.split("/").at(-1));
    }
    return originalLoad.call(this, request, ...rest);
  };
  actions = compile("actions");
} finally { Module._load = originalLoad; }
function form(email) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    companyName: "Empresa nueva", fullName: "Ana Prueba", email,
    phone: "123456789", password: "contraseña de prueba", acceptedTerms: "on",
  })) data.set(key, value);
  return data;
}
function newClient() { return { cookies: new Map(), mail: null }; }
process.env.INVEX_AUTH_SECRET = "local-integration-only-secret-at-least-32-characters";

test("registro concurrente crea empresa propia sin reclamar usuario ni solicitud histórica", async () => {
  const email = randomUUID() + "@example.test";
  const old = await db.company.create({ data: { name: "Empresa histórica", approvalStatus: "APPROVED" } });
  const oldUser = await db.user.create({ data: { companyId: old.id, email, passwordHash: null, status: "PENDING" } });
  const oldRequest = await db.registrationRequest.create({ data: {
    companyId: old.id, companyName: old.name, ownerFirstName: "Anterior", email,
    passwordHash: "historical", expiresAt: new Date(Date.now() + 60000), status: "PENDING",
  } });
  const sessions = [newClient(), newClient()];
  const results = await Promise.all(sessions.map((session) => clients.run(session, () => actions.requestInvexSignupCode(form(email)))));
  assert.ok(results.some((result) => result.success), JSON.stringify(results));
  const confirmations = [];
  for (let i = 0; i < results.length; i++) {
    if (!results[i].success) continue;
    const session = sessions[i];
    const copies = [0, 1].map(() => ({ ...session, cookies: new Map(session.cookies) }));
    confirmations.push(...await Promise.all(copies.map((copy) => clients.run(copy,
      () => actions.confirmInvexSignupCode(results[i].verificationId, session.mail.code)))));
  }
  assert.equal(confirmations.filter((result) => result.success).length, 1, JSON.stringify(confirmations));
  const users = await db.user.findMany({ where: { email }, orderBy: { createdAt: "asc" } });
  const credentialed = users.filter((user) => user.passwordHash !== null);
  assert.equal(credentialed.length, 1);
  assert.notEqual(credentialed[0].companyId, old.id);
  assert.equal((await db.company.findUniqueOrThrow({ where: { id: credentialed[0].companyId } })).approvalStatus, "PENDING");
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: oldUser.id } })).passwordHash, null);
  assert.equal((await db.registrationRequest.findUniqueOrThrow({ where: { id: oldRequest.id } })).companyId, old.id);
  assert.equal((await db.company.findUniqueOrThrow({ where: { id: old.id } })).name, "Empresa histórica");
  await assert.rejects(scoped("invex_signup", [["app.company_id", old.id], ["app.registration_email", email]],
    (tx) => tx.$executeRaw`UPDATE public."User" SET "passwordHash" = 'forbidden' WHERE "id" = ${oldUser.id}`));
});
test.after(async () => { await db.$disconnect(); });
