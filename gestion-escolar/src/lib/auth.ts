import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { getDb, schema } from "@/db";
import { and, eq, isNull } from "drizzle-orm";
import { recordAudit } from "./audit";

export type AppRole = "conduccion" | "docente" | "preceptor" | "eoe" | "familia" | "estudiante";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  staffId: string | null;
  guardianId: string | null;
  studentId: string | null;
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

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const oauthScope =
  process.env.ENABLE_GOOGLE_DRIVE_OAUTH_SCOPE === "true"
    ? "openid email profile https://www.googleapis.com/auth/drive.readonly"
    : "openid email profile";

if (googleClientId && googleClientSecret) {
  providers.push(
    Google({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      authorization: {
        params: {
          prompt: "select_account",
          scope: oauthScope,
        },
      },
    }),
  );
}

// Bloque 2.2: Acceso exclusivo para Rol Estudiante / Egresados históricos mediante DNI + correo registrado
providers.push(
  Credentials({
    id: "student-dni",
    name: "Acceso Estudiante / Egresado por DNI",
    credentials: {
      dni: { label: "DNI", type: "text" },
      email: { label: "Correo electrónico", type: "email" },
    },
    async authorize(credentials) {
      const cleanDni = String(credentials?.dni ?? "").replace(/\D/g, "").trim();
      const inputEmail = String(credentials?.email ?? "").trim().toLowerCase();
      if (!cleanDni || cleanDni.length < 6) return null;

      const db = await getDb();
      const allActiveStu = await db
        .select()
        .from(schema.students)
        .where(isNull(schema.students.deletedAt));

      const stu = allActiveStu.find((s) => s.dni.replace(/\D/g, "") === cleanDni);
      if (!stu) return null;

      const stuEmail = (stu.email ?? "").trim().toLowerCase();
      if (stuEmail) {
        // Si el estudiante tiene correo registrado en Legajo/Libro Matriz, exigir coincidencia
        if (!inputEmail || inputEmail !== stuEmail) return null;
      } else if (!stu.isHistoricalExternal && stu.status !== "completa_carrera") {
        // Estudiantes regulares activos requieren correo previamente cargado en Legajo o Libro Matriz
        return null;
      }

      const effectiveEmail =
        stuEmail ||
        (inputEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)
          ? inputEmail
          : `dni-${cleanDni}@estudiante.ees45.local`);

      if (!stuEmail && inputEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)) {
        await db
          .update(schema.students)
          .set({ email: inputEmail, updatedAt: new Date() })
          .where(eq(schema.students.id, stu.id));
      }

      // Buscar o crear cuenta de usuario con rol "estudiante" (sin tocar jamás roles institucionales)
      let [dbUser] = await db
        .select()
        .from(schema.users)
        .where(and(eq(schema.users.studentId, stu.id), eq(schema.users.role, "estudiante")))
        .limit(1);

      if (!dbUser) {
        const [byEmail] = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, effectiveEmail))
          .limit(1);

        if (byEmail) {
          if (byEmail.role !== "estudiante") return null;
          const [upd] = await db
            .update(schema.users)
            .set({ studentId: stu.id, status: "activo", lastAccessAt: new Date() })
            .where(eq(schema.users.id, byEmail.id))
            .returning();
          dbUser = upd;
        } else {
          const [created] = await db
            .insert(schema.users)
            .values({
              email: effectiveEmail,
              name: `${stu.lastName}, ${stu.firstName}`,
              role: "estudiante",
              studentId: stu.id,
              status: "activo",
              isTest: false,
              lastAccessAt: new Date(),
            })
            .returning();
          dbUser = created;
        }
      } else {
        await db
          .update(schema.users)
          .set({ status: "activo", lastAccessAt: new Date() })
          .where(eq(schema.users.id, dbUser.id));
      }

      await recordAudit({
        userId: dbUser.id,
        userEmail: dbUser.email,
        role: "estudiante",
        action: "auth.login_student_dni",
        entity: "users",
        entityId: dbUser.id,
      });

      return {
        id: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
      };
    },
  }),
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret:
    process.env.AUTH_SECRET?.trim() ||
    (process.env.NODE_ENV !== "production" ? "local-fallback-set-AUTH_SECRET-in-production" : undefined),
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers,
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "student-dni") {
        return Boolean(user?.id);
      }

      const email = (user.email ?? "").trim().toLowerCase();
      if (!email) return false;
      if (account?.provider !== "google") return false;

      const db = await getDb();
      let [dbUser] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);

      // Bloque 2: Si el correo Google coincide con el correo cargado en el Legajo / Libro Matriz de un estudiante, habilitar rol Estudiante automáticamente
      if (!dbUser) {
        const [matchedStu] = await db
          .select()
          .from(schema.students)
          .where(and(eq(schema.students.email, email), isNull(schema.students.deletedAt)))
          .limit(1);

        if (matchedStu) {
          const [createdStuUser] = await db
            .insert(schema.users)
            .values({
              email,
              name: `${matchedStu.lastName}, ${matchedStu.firstName}`,
              role: "estudiante",
              studentId: matchedStu.id,
              status: "activo",
              isTest: false,
            })
            .returning();
          dbUser = createdStuUser;
        }
      }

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
      token.studentId = dbUser.studentId;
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
        studentId: (token.studentId as string | null) ?? null,
        isTest: Boolean(token.isTest),
        sessionVersion: Number(token.sessionVersion ?? 1),
      };
      return session;
    },
  },
});
