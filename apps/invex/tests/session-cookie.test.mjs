import assert from "node:assert/strict";
import test from "node:test";
import { invexLegacySessionCookieName, invexSessionCookieName, invexSessionCookieOptions } from "../lib/session-cookie.ts";

test("las sesiones de producción usan cookies exclusivas del host", () => {
  for (const kind of ["tenant", "platform"]) {
    const name = invexSessionCookieName(kind, true);
    const options = invexSessionCookieOptions(kind, true, 3600);
    assert.equal(name, `__Host-${invexLegacySessionCookieName(kind)}`);
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.path, "/");
    assert.equal("domain" in options, false);
    assert.equal(options.sameSite, kind === "platform" ? "strict" : "lax");
  }
  assert.notEqual(invexSessionCookieName("tenant", true), invexSessionCookieName("platform", true));
});

test("el cierre expira la cookie con los mismos atributos de seguridad", () => {
  const options = invexSessionCookieOptions("platform", true, 0);
  assert.equal(options.maxAge, 0);
  assert.equal(options.secure, true);
  assert.equal(options.httpOnly, true);
  assert.equal(options.path, "/");
  assert.equal("domain" in options, false);
  assert.equal(invexSessionCookieName("tenant", false), "invex_session");
  assert.equal(invexSessionCookieOptions("tenant", false, 1).secure, false);
});
