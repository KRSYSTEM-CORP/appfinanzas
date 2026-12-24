import { NextResponse } from "next/server";
import { getAuthPrisma, getPlatformAdminPrisma, getPrisma, getSignupPrisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await Promise.all([
      getPrisma().$queryRaw`SELECT 1`,
      getAuthPrisma().$queryRaw`SELECT 1`,
      getSignupPrisma().$queryRaw`SELECT 1`,
      getPlatformAdminPrisma().$queryRaw`SELECT 1`,
    ]);
    return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
