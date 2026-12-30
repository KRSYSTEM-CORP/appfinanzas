import "server-only";

import { createHash } from "node:crypto";
import { withAuthLoginKey } from "@/lib/db-context";

function rateLimitKey(scope: string, identifier: string): string {
  const digest = createHash("sha256").update(identifier.trim().toLowerCase()).digest("hex");
  return `invex:rate:${scope.slice(0, 40)}:${digest}`;
}

/** A database-backed sliding window shared by all application instances. */
export async function consumeRateLimit(
  scope: string,
  identifier: string,
  maxAttempts: number,
  windowMs: number,
): Promise<boolean> {
  const key = rateLimitKey(scope, identifier);
  return withAuthLoginKey(key, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const cutoff = new Date(Date.now() - windowMs);
    await tx.loginAttempt.deleteMany({ where: { key, createdAt: { lt: cutoff } } });
    const count = await tx.loginAttempt.count({ where: { key, createdAt: { gte: cutoff } } });
    if (count >= maxAttempts) return false;
    await tx.loginAttempt.create({ data: { key }, select: { id: true } });
    return true;
  });
}

/** Reset a successful authentication's counter while holding the same lock. */
export async function clearRateLimit(scope: string, identifier: string): Promise<void> {
  const key = rateLimitKey(scope, identifier);
  await withAuthLoginKey(key, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    await tx.loginAttempt.deleteMany({ where: { key } });
  });
}

/** Reserve one attempt. A successful check may remove only its own reservation. */
export async function reserveRateLimitAttempt(scope:string, identifier:string, maxAttempts:number, windowMs:number):Promise<string|null> {
  const key=rateLimitKey(scope,identifier);
  return withAuthLoginKey(key,async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const cutoff=new Date(Date.now()-windowMs);
    await tx.loginAttempt.deleteMany({where:{key,createdAt:{lt:cutoff}}});
    if(await tx.loginAttempt.count({where:{key,createdAt:{gte:cutoff}}})>=maxAttempts)return null;
    return (await tx.loginAttempt.create({data:{key},select:{id:true}})).id;
  });
}
export async function releaseRateLimitAttempt(scope:string,identifier:string,id:string):Promise<void> {
  const key=rateLimitKey(scope,identifier);
  await withAuthLoginKey(key,async tx=>{
    await tx.loginAttempt.deleteMany({where:{id,key}});
  });
}
