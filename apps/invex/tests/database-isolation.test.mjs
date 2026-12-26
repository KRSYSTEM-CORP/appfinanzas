import assert from "node:assert/strict";
import test from "node:test";
import { assertInvexDatabaseIsolation } from "../lib/database-isolation.ts";

const valid = () => ({
  DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_invex?sslmode=require",
  AUTH_DATABASE_URL: "postgresql://auth:example@db.example.test/kr_invex?sslmode=require",
  SIGNUP_DATABASE_URL: "postgresql://signup:example@db.example.test/kr_invex?sslmode=require",
  PLATFORM_ADMIN_DATABASE_URL: "postgresql://platform:example@db.example.test/kr_invex?sslmode=require",
});

test("acepta cuatro conexiones independientes a la base dedicada", () => {
  assert.doesNotThrow(() => assertInvexDatabaseIsolation(valid()));
  const docker = Object.fromEntries(Object.entries(valid()).map(([key, value]) => [
    key, value.replace("db.example.test", "postgres:5432").replace("sslmode=require", "sslmode=disable"),
  ]));
  assert.doesNotThrow(() => assertInvexDatabaseIsolation(docker));
});

test("rechaza otra base, otro servidor, usuarios repetidos y conexiones sin TLS", () => {
  for (const change of [
    { DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_pos?sslmode=require" },
    { AUTH_DATABASE_URL: "postgresql://auth:example@other.example.test/kr_invex?sslmode=require" },
    { SIGNUP_DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_invex?sslmode=require" },
    { DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_invex?sslmode=disable" },
    { DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_invex?sslmode=require&options=-c%20role%3Dadmin" },
    { DATABASE_URL: "postgresql://runtime:example@db.example.test/kr_invex?sslmode=require&sslmode=disable" },
    { AUTH_DATABASE_URL: undefined },
    { MIGRATION_DATABASE_URL: "postgresql://owner:secret@db.example.test/kr_invex" },
    { SOURCE_DATABASE_URL: "postgresql://source:secret@db.example.test/kr_pos" },
  ]) {
    assert.throws(() => assertInvexDatabaseIsolation({ ...valid(), ...change }));
  }
});

test("los errores no exponen credenciales", () => {
  assert.throws(
    () => assertInvexDatabaseIsolation({ ...valid(), DATABASE_URL: "postgresql://private:secret@db.example.test/other" }),
    (error) => !error.message.includes("secret") && !error.message.includes("private"),
  );
});
