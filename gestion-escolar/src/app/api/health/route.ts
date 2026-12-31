import { NextResponse } from "next/server";

export async function GET() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const nextAuthUrl = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "").trim();

  return NextResponse.json({
    ok: true,
    service: "gestion-escolar-ees45",
    mode: "production",
    database: process.env.DATABASE_URL ? "postgresql" : "pglite-local",
    googleOAuthConfigured: Boolean(clientId && clientSecret),
    googleClientIdEndsWithGoogle: clientId.endsWith(".apps.googleusercontent.com"),
    authSecretConfigured: Boolean(process.env.AUTH_SECRET?.trim()),
    nextAuthUrlValid: nextAuthUrl.startsWith("https://") || nextAuthUrl.startsWith("http://localhost"),
    timestamp: new Date().toISOString(),
  });
}
