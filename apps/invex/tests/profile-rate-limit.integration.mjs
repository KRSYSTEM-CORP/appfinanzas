import test from "node:test";
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
const url=process.env.INVEX_TEST_DATABASE_URL;
if(!url || !["localhost","127.0.0.1"].includes(new URL(url).hostname) || !new URL(url).pathname.endsWith("_test")) throw new Error("Se requiere una base local de pruebas.");
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:12})});
const require=createRequire(import.meta.url),ts=require("typescript");
const file=join(dirname(dirname(fileURLToPath(import.meta.url))),"lib/rate-limit.ts");
const original=Module._load;
let limiter;
try {
  Module._load=function(name,...rest){
    if(name==="server-only")return {};
    if(name==="@/lib/db-context")return {withAuthLoginKey:(key,fn)=>db.$transaction(async tx=>{
      await tx.$executeRaw`SET LOCAL ROLE invex_auth`;
      await tx.$executeRaw`SELECT set_config('app.login_key', ${key}, true)`;
      return fn(tx);
    },{timeout:15000,maxWait:15000})};
    return original.call(this,name,...rest);
  };
  const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(dirname(file));
  mod._compile(ts.transpileModule(readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
  limiter=mod.exports;
} finally {Module._load=original;}
test("los aciertos liberan solo su intento y no borran fallos concurrentes",async()=>{
  const id=randomUUID(),scope="profile-test";
  const results=await Promise.all(Array.from({length:12},()=>limiter.reserveRateLimitAttempt(scope,id,5,900000)));
  const reserved=results.filter(Boolean);assert.equal(reserved.length,5);
  await limiter.releaseRateLimitAttempt(scope,id+"otro",reserved[0]);
  assert.equal(await limiter.reserveRateLimitAttempt(scope,id,5,900000),null);
  await limiter.releaseRateLimitAttempt(scope,id,reserved[0]);
  assert.ok(await limiter.reserveRateLimitAttempt(scope,id,5,900000));
  assert.equal(await limiter.reserveRateLimitAttempt(scope,id,5,900000),null);
});
test.after(async()=>{await db.$disconnect()});
