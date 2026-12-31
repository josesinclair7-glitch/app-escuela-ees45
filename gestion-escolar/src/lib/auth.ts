import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";
import { recordAudit } from "./audit";

export type AppRole = "conduccion" | "docente" | "preceptor" | "eoe" | "familia";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  staffId: string | null;
  guardianId: string | null;
  isTest: boolean;
  sessionVersion: number;
}

declare module "next-auth" {
  interface Session {
    user: SessionUser & DefaultSession["user"];
  }
}

const INSTITUTIONAL_ROLES: AppRole[] = ["conduccion", "docente", "preceptor", "eoe"];
const INSTITUTIONAL_DOMAIN = "@abc.gob.ar";

type CachedDriveToken = { accessToken: string; expiresAt: number; userEmail: string };
const gDrive = globalThis as unknown as { __geiDriveAuth?: CachedDriveToken };

export function getCachedConduccionDriveToken(): string | null {
  const tok = gDrive.__geiDriveAuth;
  if (!tok) return null;
  if (Date.now() >= tok.expiresAt - 30_000) return null;
  return tok.accessToken;
}

export function isInstitutionalDomain(email: string): boolean {
  return email.trim().toLowerCase().endsWith(INSTITUTIONAL_DOMAIN);
}

const providers = [];

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          prompt: "select_account",
          scope: "openid email profile https://www.googleapis.com/auth/drive.readonly",
        },
      },
    }),
  );
}

if (process.env.ALLOW_DEV_LOGIN !== "false") {
  providers.push(
    Credentials({
      id: "dev-credentials",
      name: "Acceso de Prueba / Local",
      credentials: {
        email: { label: "Correo autorizado", type: "email" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        if (!email) return null;
        const db = await getDb();
        const rows = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
        const user = rows[0];
        if (!user) return null;
        if (user.status !== "activo" && user.status !== "invitado") return null;

        // Validación de dominio institucional también en modo local (salvo cuentas explícitas de familia)
        if (INSTITUTIONAL_ROLES.includes(user.role as AppRole) && !isInstitutionalDomain(user.email)) {
          return null;
        }

        await db
          .update(schema.users)
          .set({ status: "activo", lastAccessAt: new Date() })
          .where(eq(schema.users.id, user.id));

        await recordAudit({
          userId: user.id,
          userEmail: user.email,
          role: user.role,
          action: "auth.login_local",
          entity: "users",
          entityId: user.id,
        });

        return {
          id: user.id,
          email: user.email,
          name: user.name,
        };
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET || "dev-only-change-in-production-ees45-1650-24",
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers,
  callbacks: {
    async signIn({ user, account }) {
      const email = (user.email ?? "").trim().toLowerCase();
      if (!email) return false;

      if (account?.provider === "google") {
        const db = await getDb();
        const rows = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
        const dbUser = rows[0];

        // Nadie entra automáticamente: debe estar en la lista de usuarios autorizados
        if (!dbUser || (dbUser.status !== "activo" && dbUser.status !== "invitado")) {
          await recordAudit({
            userEmail: email,
            action: "auth.denied_not_authorized",
            entity: "users",
            after: { provider: "google", reason: dbUser ? dbUser.status : "not_in_allowlist" },
          });
          return false;
        }

        // Validación estricta de dominio @abc.gob.ar para perfiles institucionales
        if (INSTITUTIONAL_ROLES.includes(dbUser.role as AppRole) && !isInstitutionalDomain(email)) {
          await recordAudit({
            userId: dbUser.id,
            userEmail: email,
            role: dbUser.role,
            action: "auth.denied_invalid_domain",
            entity: "users",
            entityId: dbUser.id,
          });
          return false;
        }

        await db
          .update(schema.users)
          .set({ status: "activo", lastAccessAt: new Date() })
          .where(eq(schema.users.id, dbUser.id));

        if (dbUser.role === "conduccion" && account.access_token) {
          const expiresSec = typeof account.expires_at === "number" ? account.expires_at * 1000 : Date.now() + 3500_000;
          gDrive.__geiDriveAuth = {
            accessToken: account.access_token,
            expiresAt: expiresSec,
            userEmail: dbUser.email,
          };
        }

        await recordAudit({
          userId: dbUser.id,
          userEmail: dbUser.email,
          role: dbUser.role,
          action: "auth.login_google",
          entity: "users",
          entityId: dbUser.id,
        });
      }
      return true;
    },

    async jwt({ token, user }) {
      const email = (user?.email ?? token.email ?? "").toString().trim().toLowerCase();
      if (!email) return token;

      const db = await getDb();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
      const dbUser = rows[0];
      if (!dbUser || dbUser.status !== "activo") {
        // Sesión revocada o suspendida
        return { ...token, revoked: true };
      }

      token.sub = dbUser.id;
      token.email = dbUser.email;
      token.name = dbUser.name;
      token.role = dbUser.role;
      token.staffId = dbUser.staffId;
      token.guardianId = dbUser.guardianId;
      token.isTest = dbUser.isTest;
      token.sessionVersion = dbUser.sessionVersion;
      token.revoked = false;
      return token;
    },

    async session({ session, token }) {
      if (token.revoked || !token.sub) {
        return { ...session, user: undefined as unknown as SessionUser };
      }
      session.user = {
        ...session.user,
        id: String(token.sub),
        email: String(token.email ?? ""),
        name: String(token.name ?? ""),
        role: token.role as AppRole,
        staffId: (token.staffId as string | null) ?? null,
        guardianId: (token.guardianId as string | null) ?? null,
        isTest: Boolean(token.isTest),
        sessionVersion: Number(token.sessionVersion ?? 1),
      };
      return session;
    },
  },
});
