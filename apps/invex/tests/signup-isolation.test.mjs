import assert from "node:assert/strict";
import test from "node:test";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const lib = join(dirname(dirname(fileURLToPath(import.meta.url))), "lib");
function compile(name) {
  const path = join(lib, name + ".ts");
  const source = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = new Module(path);
  mod.filename = path;
  mod.paths = Module._nodeModulePaths(dirname(path));
  mod._compile(source, path);
  return mod.exports;
}

let fixture;
const forbidden = () => { throw new Error("No se permite reclamar ni modificar una empresa existente"); };
const mocks = {
  "next/navigation": {},
  "next/cache": { revalidatePath() {} },
  "next/headers": {
    headers: async () => ({ get: () => "127.0.0.1" }),
    cookies: async () => ({
      get: (key) => fixture.cookies.get(key),
      set: (key, value) => fixture.cookies.set(key, { value }),
    }),
  },
  "@/lib/auth": {},
  "@/lib/profile-ticket": {},
  "@/lib/access-appeal-store": { AppealError: class extends Error {}, createAccessAppeal: forbidden },
  "@/lib/password": { hashPassword: async () => "hash-invex", PasswordCapacityError: class extends Error {} },
  "@/lib/rate-limit": { consumeRateLimit: async () => true, clearRateLimit: async () => {} },
  "@/lib/warehouse-idempotency": {},
  "@/lib/product-intent": {},
  "@/lib/admin-auth": {},
  "@/lib/db-context": {
    withAuthUser: async (email, fn) => fn({ user: {
      findFirst: async () => fixture.users.get(email)?.passwordHash ? fixture.users.get(email) : null,
    } }),
    withSignupContext: async (_context, fn) => fn(fixture.tx),
  },
  "@/lib/tenant": { withTenant: forbidden, withActiveTenant: forbidden, withExclusiveTenant: forbidden },
  "@/lib/signup-owner": { createSignupOwner: async (_tx, owner) => { fixture.owners.push(owner); } },
  "@/lib/approval-audit": {},
  "@/lib/email": { sendInvexVerificationCode: async (email, code) => { fixture.mail = { email, code }; return true; } },
  "@/lib/turnstile": { verifyInvexTurnstileToken: async () => true },
  "@/lib/guards": {},
};
const originalLoad = Module._load;
let actions;
try {
  Module._load = function (request, ...rest) {
    if (Object.hasOwn(mocks, request)) return mocks[request];
    if (request === "@/lib/access-appeal-policy") return compile("access-appeal-policy");
    if (request === "@/lib/company-contact") return compile("company-contact");
    if (request === "@/lib/signup-challenge") return compile("signup-challenge");
    return originalLoad.call(this, request, ...rest);
  };
  actions = compile("actions");
} finally { Module._load = originalLoad; }

function setup() {
  process.env.INVEX_AUTH_SECRET = "test-only-secret-with-at-least-32-characters";
  const requests = new Map();
  const created = [];
  const create = (kind) => async ({ data }) => {
    const record = { ...data, id: data.id ?? kind + "-new" };
    created.push({ kind, ...record });
    return record;
  };
  const tx = {
    $executeRaw: async () => 1,
    registrationRequest: {
      findFirst: async ({ where }) => {
        const found = [...requests.values()].find((r) => r.email === where.email && r.status === where.status &&
          (where.companyId !== null || r.companyId === null));
        return found ? { ...found } : null;
      },
      findUnique: async ({ where }) => requests.get(where.id) ?? null,
      create: async ({ data }) => { requests.set(data.id, { ...data }); return data; },
      update: async ({ where, data }) => { Object.assign(requests.get(where.id), data); return requests.get(where.id); },
      updateMany: async ({ where, data }) => {
        const r = requests.get(where.id);
        if (!r || (where.codeHash && r.codeHash !== where.codeHash) || r.verifiedAt) return { count: 0 };
        if (data.attempts?.increment) r.attempts += data.attempts.increment;
        else Object.assign(r, data);
        return { count: 1 };
      },
    },
    company: { create: create("company"), findUnique: forbidden },
    branch: { create: create("branch") },
    companyRole: { create: create("role") },
    invexWarehouse: { create: create("warehouse") },
    invexLocation: { create: create("location") },
    user: { updateMany: forbidden },
  };
  fixture = { tx, requests, created, owners: [], users: new Map(), cookies: new Map(), mail: null };
}
function form() {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    companyName: "Empresa propia Invex", fullName: "Ana Prueba", email: "ana@example.test",
    phone: "123456789", password: "contraseña de prueba", acceptedTerms: "on",
  })) data.set(key, value);
  return data;
}

test("un correo nuevo crea una empresa Invex propia pendiente al verificar el código", async () => {
  setup();
  const request = await actions.requestInvexSignupCode(form());
  assert.equal(request.success, true);
  assert.equal(fixture.requests.get(request.verificationId).companyId, null);
  const confirmation = await actions.confirmInvexSignupCode(request.verificationId, fixture.mail.code);
  assert.equal(confirmation.success, true, confirmation.error);
  const company = fixture.created.find((r) => r.kind === "company");
  assert.equal(company.name, "Empresa propia Invex");
  assert.equal(company.approvalStatus, "PENDING");
  assert.equal(fixture.owners.length, 1);
  assert.equal(fixture.owners[0].companyId, company.id);
  assert.equal(fixture.requests.get(request.verificationId).companyId, company.id);
});

test("un usuario histórico sin contraseña no determina ni modifica la empresa nueva", async () => {
  setup();
  fixture.users.set("ana@example.test", {
    id: "legacy-user", companyId: "legacy-company", status: "PENDING",
    passwordHash: null, isSuperAdmin: false,
  });
  const result = await actions.requestInvexSignupCode(form());
  assert.equal(result.success, true, result.error);
  const confirmation = await actions.confirmInvexSignupCode(result.verificationId, fixture.mail.code);
  assert.equal(confirmation.success, true, confirmation.error);
  assert.notEqual(fixture.owners[0].companyId, "legacy-company");
  assert.equal(fixture.users.get("ana@example.test").companyId, "legacy-company");
});

test("una solicitud antigua vinculada no se puede reclamar ni confirmar", async () => {
  setup();
  const request = await actions.requestInvexSignupCode(form());
  assert.equal(request.success, true);
  const code = fixture.mail.code;
  fixture.requests.get(request.verificationId).companyId = "legacy-company";
  const confirmation = await actions.confirmInvexSignupCode(request.verificationId, code);
  assert.equal(confirmation.success, false);
  assert.equal(fixture.created.length, 0);
  assert.equal(fixture.owners.length, 0);
  assert.equal(fixture.requests.get(request.verificationId).companyId, "legacy-company");
  const retry = await actions.requestInvexSignupCode(form());
  assert.equal(retry.success, true, retry.error);
  assert.notEqual(retry.verificationId, request.verificationId);
  assert.equal(fixture.requests.get(retry.verificationId).companyId, null);
  assert.equal(fixture.requests.get(request.verificationId).companyId, "legacy-company");
});

test("una credencial Invex existente no se reemplaza durante el registro", async () => {
  setup();
  fixture.users.set("ana@example.test", { id: "existing", companyId: "existing-company", passwordHash: "existing-hash" });
  const result = await actions.requestInvexSignupCode(form());
  assert.equal(result.success, false);
  assert.equal(fixture.requests.size, 0);
  assert.equal(fixture.created.length, 0);
});

test("dos reintentos concurrentes no sustituyen el desafío ganador", async () => {
  setup();
  const initial = await actions.requestInvexSignupCode(form());
  assert.equal(initial.success, true);
  const retries = await Promise.all([
    actions.requestInvexSignupCode(form()), actions.requestInvexSignupCode(form()),
  ]);
  assert.equal(retries.filter((result) => result.success).length, 1);
  assert.equal(retries.filter((result) => !result.success).length, 1);
  const result = await actions.confirmInvexSignupCode(initial.verificationId, fixture.mail.code);
  assert.equal(result.success, true, result.error);
  assert.equal(fixture.owners.length, 1);
});
