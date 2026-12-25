import assert from "node:assert/strict";
import test from "node:test";
import {
  createSignupChallenge, matchesSignupCode, signupChallengeNonce, signupCodeHash,
} from "../lib/signup-challenge.ts";

const id = "79b2c899-b5cf-4762-b732-aedce46fed37";
const otherId = "f261c129-fdc6-47ee-8f24-0cd583149012";
const secret = "test-only-secret-at-least-thirty-two-characters";

test("el código solo funciona con el navegador que inició el registro", () => {
  const challenge = createSignupChallenge(id, "123456", secret);
  const nonce = signupChallengeNonce(id, challenge.cookie, challenge.codeHash, secret);
  assert.ok(nonce);
  assert.equal(matchesSignupCode(id, nonce, "123456", challenge.codeHash, secret), true);
  assert.equal(matchesSignupCode(id, nonce, "123457", challenge.codeHash, secret), false);
  assert.equal(signupChallengeNonce(otherId, challenge.cookie, challenge.codeHash, secret), null);
  assert.equal(signupChallengeNonce(id, undefined, challenge.codeHash, secret), null);
  assert.equal(signupChallengeNonce(id, challenge.cookie, challenge.codeHash, "x".repeat(32)), null);
});

test("reemplazar una solicitud invalida la cookie anterior aunque se conozca el OTP nuevo", () => {
  const original = createSignupChallenge(id, "123456", secret);
  const replacement = createSignupChallenge(id, "654321", secret);
  assert.equal(signupChallengeNonce(id, original.cookie, replacement.codeHash, secret), null);
  assert.equal(signupChallengeNonce(id, replacement.cookie, original.codeHash, secret), null);
  assert.equal(signupChallengeNonce(id, original.cookie, "a".repeat(64), secret), null);
});

test("reenviar conserva el navegador y cambia el código", () => {
  const challenge = createSignupChallenge(id, "123456", secret);
  const nonce = signupChallengeNonce(id, challenge.cookie, challenge.codeHash, secret);
  assert.ok(nonce);
  const nextHash = signupCodeHash(id, nonce, "654321", secret);
  assert.equal(signupChallengeNonce(id, challenge.cookie, nextHash, secret), nonce);
  assert.equal(matchesSignupCode(id, nonce, "123456", nextHash, secret), false);
  assert.equal(matchesSignupCode(id, nonce, "654321", nextHash, secret), true);
});
