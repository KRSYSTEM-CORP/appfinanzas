import assert from "node:assert/strict";
import test from "node:test";
import { assertInvexDatabaseIsolation } from "../lib/database-isolation.ts";

const env = () => ({
  DATABASE_URL: "postgresql://runtime:one@db.example.test:5432/kr_invex?sslmode=require",
  AUTH_DATABASE_URL: "postgresql://auth:two@db.example.test:5432/kr_invex?sslmode=require",
  SIGNUP_DATABASE_URL: "postgresql://signup:three@db.example.test:5432/kr_invex?sslmode=require",
  PLATFORM_ADMIN_DATABASE_URL: "postgresql://platform:four@db.example.test:5432/kr_invex?sslmode=require",
});

test("rechaza redirecciones y opciones de conexión que alteran el destino efectivo", () => {
  const base = "postgresql://auth:two@db.example.test:5432/kr_invex";
  for (const suffix of [
    "?sslmode=require&host=other.example.test",
    "?sslmode=require&port=6432",
    "?sslmode=require&options=-c%20search_path%3Dother",
    "?sslmode=require&host=%2Ftmp",
    "?sslmode=require#fragment",
    "?sslmode=require&sslmode=disable",
    "?sslmode=disable&sslmode=require",
  ]) {
    assert.throws(() => assertInvexDatabaseIsolation({ ...env(), AUTH_DATABASE_URL: base + suffix }), suffix);
  }
});

test("rechaza puertos distintos, rutas codificadas y usuarios equivalentes codificados", () => {
  for (const auth of [
    "postgresql://auth:two@db.example.test:6432/kr_invex?sslmode=require",
    "postgresql://auth:two@db.example.test:5432/kr_invex%2Fkr_pos?sslmode=require",
    "postgresql://%72untime:two@db.example.test:5432/kr_invex?sslmode=require",
  ]) {
    assert.throws(() => assertInvexDatabaseIsolation({ ...env(), AUTH_DATABASE_URL: auth }));
  }
});
