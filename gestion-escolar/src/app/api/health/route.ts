import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "gestion-escolar-ees45",
    mode: "production",
    database: process.env.DATABASE_URL ? "postgresql" : "pglite-local",
    googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    timestamp: new Date().toISOString(),
  });
}
