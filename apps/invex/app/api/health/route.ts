import { NextResponse } from "next/server";
import { getAuthPrisma, getPlatformAdminPrisma, getPrisma, getSignupPrisma } from "@/lib/db";
import { createCachedHealthCheck } from "@/lib/health-check";

export const dynamic = "force-dynamic";

const checkHealth = createCachedHealthCheck(async () => {
  const checks = await Promise.allSettled([
    getPrisma().$queryRaw`SELECT 1`,
    getAuthPrisma().$queryRaw`SELECT 1`,
    getSignupPrisma().$queryRaw`SELECT 1`,
    getPlatformAdminPrisma().$queryRaw`SELECT 1`,
  ]);
  return checks.every((result) => result.status === "fulfilled");
});

export async function GET() {
  const healthy = await checkHealth();
  return NextResponse.json(
    { status: healthy ? "ok" : "unavailable" },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
