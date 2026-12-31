import "server-only";
import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";

export interface NotifyPayload {
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  sendEmail?: boolean;
  sendPush?: boolean;
}

async function trySendEmail(to: string, subject: string, text: string): Promise<string> {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return "sin_smtp_configurado";
  try {
    const nodemailer = await import("nodemailer");
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
      to,
      subject,
      text,
    });
    return "enviado";
  } catch (err) {
    console.error("[email] error:", err);
    return "error";
  }
}

async function trySendPush(tokens: string[], title: string, body: string): Promise<string> {
  if (!tokens.length) return "sin_tokens";
  if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_PRIVATE_KEY) return "sin_fcm_configurado";
  try {
    const { initializeApp, getApps, cert } = await import("firebase-admin/app");
    const { getMessaging } = await import("firebase-admin/messaging");
    if (!getApps().length) {
      initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        }),
      });
    }
    await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
    });
    return "enviado";
  } catch (err) {
    console.error("[fcm] error:", err);
    return "error";
  }
}

export async function notifyUser(payload: NotifyPayload): Promise<{ emailStatus?: string; pushStatus?: string }> {
  const db = await getDb();
  await db.insert(schema.notifications).values({
    userId: payload.userId,
    type: payload.type,
    title: payload.title,
    body: payload.body ?? null,
    link: payload.link ?? null,
  });

  const res: { emailStatus?: string; pushStatus?: string } = {};
  if (payload.sendEmail || payload.sendPush) {
    const u = await db.select().from(schema.users).where(eq(schema.users.id, payload.userId)).limit(1);
    if (u.length) {
      if (payload.sendEmail) {
        res.emailStatus = await trySendEmail(u[0].email, payload.title, payload.body ?? payload.title);
      }
      if (payload.sendPush) {
        const tokens = Array.isArray(u[0].pushTokens) ? (u[0].pushTokens as string[]) : [];
        res.pushStatus = await trySendPush(tokens, payload.title, payload.body ?? payload.title);
      }
    }
  }
  return res;
}
