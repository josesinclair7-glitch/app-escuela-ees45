import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const nextAuthUrl = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "").trim();
  const dbUrl = (process.env.DATABASE_URL ?? "").trim();

  let dbHost = "none";
  if (dbUrl) {
    try {
      dbHost = new URL(dbUrl).hostname;
    } catch {
      dbHost = "invalid-url";
    }
  }

  let dbConnected = false;
  let usersCount = 0;
  let dbError: string | null = null;

  try {
    const db = await getDb();
    const rows = await db.select({ id: schema.users.id }).from(schema.users);
    dbConnected = true;
    usersCount = rows.length;
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }

  return NextResponse.json({
    ok: true,
    service: "gestion-escolar-ees45",
    mode: "production",
    database: dbUrl ? "postgresql" : "pglite-local",
    dbHost,
    dbConnected,
    usersCount,
    dbError,
    googleOAuthConfigured: Boolean(clientId && clientSecret),
    googleClientIdEndsWithGoogle: clientId.endsWith(".apps.googleusercontent.com"),
    authSecretConfigured: Boolean(process.env.AUTH_SECRET?.trim()),
    nextAuthUrlValid: nextAuthUrl.startsWith("https://") || nextAuthUrl.startsWith("http://localhost"),
    timestamp: new Date().toISOString(),
  });
}
