import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { generateLegajo } from "@/lib/legajo";
import { normalizeStudentEmail, syncStudentEmailAndAccount } from "@/lib/student-account";
import { notifyUser } from "@/lib/notifications";
import { recordAudit } from "@/lib/audit";
import { and, desc, eq, isNull } from "drizzle-orm";

export const dynamic = "force-dynamic";

function splitFullName(raw: string): { lastName: string; firstName: string } {
  const clean = raw.trim().replace(/\s+/g, " ");
  if (clean.includes(",")) {
    const [ln, ...rest] = clean.split(",");
    return {
      lastName: ln.trim().toUpperCase(),
      firstName: rest.join(" ").trim() || "-",
    };
  }
  const parts = clean.split(" ");
  if (parts.length === 1) return { lastName: parts[0].toUpperCase(), firstName: "-" };
  const lastName = parts[0].toUpperCase();
  const firstName = parts.slice(1).join(" ");
  return { lastName, firstName };
}

async function sendAccessApprovedEmail(params: {
  email: string;
  fullName: string;
  dni: string;
}): Promise<{ emailSent: boolean; message: string }> {
  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) {
    return {
      emailSent: false,
      message: "Acceso habilitado en la plataforma (configurar RESEND_API_KEY en Vercel para aviso por email).",
    };
  }
  const fromEmail =
    (process.env.RESEND_FROM_EMAIL ?? "").trim() || "E.E.S. N° 45 <onboarding@resend.dev>";

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #cbd5e1;border-radius:12px;background:#ffffff;color:#0f172a;">
      <h2 style="margin:0 0 6px;">Escuela de Educación Secundaria N° 45</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569;">Autorización de Acceso — Programa Completa Carrera</p>
      <p style="font-size:14px;">Hola <strong>${params.fullName}</strong>,</p>
      <p style="font-size:14px;">Conducción autorizó tu acceso a la plataforma con el rol <strong style="color:#059669;">Estudiante (Egresado)</strong>.</p>
      <p style="font-size:14px;">Ya podés ingresar en la pantalla de Login usando tu cuenta Google (<strong>${params.email}</strong>) o la opción <em>Acceso Estudiante / Egresado Completa Carrera con DNI</em> (DNI <strong>${params.dni}</strong> + tu correo) para inscribirte a las mesas de Completa Carrera.</p>
    </div>
  `;

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.email],
        subject: "Acceso habilitado — Mesas Completa Carrera | E.E.S. N° 45",
        html,
      }),
    });
    if (!resp.ok) {
      return { emailSent: false, message: "Acceso habilitado (no se pudo enviar el correo vía Resend)." };
    }
    return { emailSent: true, message: `Acceso habilitado y aviso enviado por email a ${params.email}.` };
  } catch {
    return { emailSent: false, message: "Acceso habilitado (error de red al contactar Resend)." };
  }
}

/**
 * POST /api/completa-carrera/access-requests
 * Público desde /login: solicitud de alta para exalumnos/egresados con autorización previa de Conducción.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const cleanDni = String(body.dni ?? "").replace(/\D/g, "").trim();
    const fullName = String(body.fullName ?? "").trim();
    const graduationYear = Number(body.graduationYear);
    const cleanEmail = normalizeStudentEmail(body.email);

    if (!cleanDni || cleanDni.length < 6 || cleanDni.length > 12) {
      return NextResponse.json({ error: "Ingresá un DNI válido (solo números)." }, { status: 400 });
    }
    if (!fullName || fullName.length < 3) {
      return NextResponse.json({ error: "Ingresá tu Apellido y Nombre completos." }, { status: 400 });
    }
    if (!Number.isInteger(graduationYear) || graduationYear < 1980 || graduationYear > 2035) {
      return NextResponse.json({ error: "Ingresá un Año de egreso válido." }, { status: 400 });
    }
    if (!cleanEmail) {
      return NextResponse.json({ error: "Ingresá un Correo electrónico válido." }, { status: 400 });
    }

    const db = await getDb();

    // Evitar solicitudes duplicadas pendientes del mismo DNI
    const existingPending = await db
      .select({ id: schema.alumniAccessRequests.id })
      .from(schema.alumniAccessRequests)
      .where(
        and(
          eq(schema.alumniAccessRequests.dni, cleanDni),
          eq(schema.alumniAccessRequests.status, "pendiente"),
        ),
      )
      .limit(1);

    if (existingPending.length > 0) {
      await db
        .update(schema.alumniAccessRequests)
        .set({ fullName, graduationYear, email: cleanEmail, updatedAt: new Date() })
        .where(eq(schema.alumniAccessRequests.id, existingPending[0].id));
    } else {
      const [created] = await db
        .insert(schema.alumniAccessRequests)
        .values({
          dni: cleanDni,
          fullName,
          graduationYear,
          email: cleanEmail,
          status: "pendiente",
        })
        .returning();

      const conduccionUsers = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(and(eq(schema.users.role, "conduccion"), eq(schema.users.status, "activo")));

      for (const cu of conduccionUsers) {
        await notifyUser({
          userId: cu.id,
          type: "solicitud_acceso_exalumno",
          title: `Solicitud de acceso (Exalumno): ${fullName}`,
          body: `DNI ${cleanDni} · Egreso ${graduationYear} · Correo: ${cleanEmail}. Revisá la pestaña "Solicitudes de Acceso (Exalumnos)" en Mesas Completa Carrera.`,
          link: "/mesas-completa-carrera",
        });
      }

      await recordAudit({
        userEmail: cleanEmail,
        role: "estudiante",
        action: "alumni_access.request",
        entity: "alumni_access_requests",
        entityId: created.id,
        after: { dni: cleanDni, fullName, graduationYear, email: cleanEmail },
      });
    }

    return NextResponse.json({
      ok: true,
      message:
        "Solicitud enviada. Conducción revisará tus datos y te notificará cuando tu acceso a la plataforma esté habilitado.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * GET /api/completa-carrera/access-requests
 * Exclusivo Conducción: lista las solicitudes de acceso de exalumnos.
 */
export async function GET() {
  try {
    await requireUser(["conduccion"]);
    const db = await getDb();
    const requests = await db
      .select()
      .from(schema.alumniAccessRequests)
      .orderBy(desc(schema.alumniAccessRequests.createdAt));

    return NextResponse.json({
      requests,
      pendingCount: requests.filter((r) => r.status === "pendiente").length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/completa-carrera/access-requests
 * Exclusivo Conducción: Autorizar acceso (crea/vincula Rol Estudiante) o Rechazar.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const id = String(body.id ?? "").trim();
    const action = body.action === "authorize" ? "authorize" : body.action === "reject" ? "reject" : "";
    const rejectionReason = body.rejectionReason ? String(body.rejectionReason).trim() : null;

    if (!id || !action) {
      return NextResponse.json({ error: "id y acción (authorize/reject) son obligatorios." }, { status: 400 });
    }

    const db = await getDb();
    const [reqRow] = await db
      .select()
      .from(schema.alumniAccessRequests)
      .where(eq(schema.alumniAccessRequests.id, id))
      .limit(1);

    if (!reqRow) {
      return NextResponse.json({ error: "Solicitud no encontrada." }, { status: 404 });
    }

    if (action === "reject") {
      await db
        .update(schema.alumniAccessRequests)
        .set({
          status: "rechazado",
          rejectionReason,
          reviewedBy: user.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.alumniAccessRequests.id, id));

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "alumni_access.reject",
        entity: "alumni_access_requests",
        entityId: id,
        after: { dni: reqRow.dni, rejectionReason },
      });

      return NextResponse.json({
        ok: true,
        message: `Solicitud de ${reqRow.fullName} rechazada (sin otorgar acceso).`,
      });
    }

    // action === "authorize"
    const allStudents = await db.select().from(schema.students).where(isNull(schema.students.deletedAt));
    let stu = allStudents.find((s) => s.dni.replace(/\D/g, "") === reqRow.dni.replace(/\D/g, ""));

    if (!stu) {
      const { lastName, firstName } = splitFullName(reqRow.fullName);
      const legInfo = await generateLegajo(lastName, reqRow.graduationYear);
      const [createdStu] = await db
        .insert(schema.students)
        .values({
          legajo: `EXA-${legInfo.legajo}`,
          legajoYear: legInfo.legajoYear,
          legajoNumber: legInfo.legajoNumber,
          lastName,
          firstName,
          dni: reqRow.dni,
          email: reqRow.email,
          status: "completa_carrera",
          graduationYear: reqRow.graduationYear,
          isHistoricalExternal: true,
          source: "SolicitudExalumno",
        })
        .returning();
      stu = createdStu;
    } else if (!stu.graduationYear) {
      await db
        .update(schema.students)
        .set({ graduationYear: reqRow.graduationYear, updatedAt: new Date() })
        .where(eq(schema.students.id, stu.id));
    }

    await syncStudentEmailAndAccount({
      studentId: stu.id,
      email: reqRow.email,
      fullName: `${stu.lastName}, ${stu.firstName}`,
      dni: stu.dni,
    });

    await db
      .update(schema.alumniAccessRequests)
      .set({
        status: "autorizado",
        linkedStudentId: stu.id,
        reviewedBy: user.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(schema.alumniAccessRequests.id, id));

    const mailRes = await sendAccessApprovedEmail({
      email: reqRow.email,
      fullName: reqRow.fullName,
      dni: reqRow.dni,
    });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "alumni_access.authorize",
      entity: "alumni_access_requests",
      entityId: id,
      after: { dni: reqRow.dni, email: reqRow.email, studentId: stu.id, emailSent: mailRes.emailSent },
    });

    return NextResponse.json({
      ok: true,
      emailSent: mailRes.emailSent,
      message: mailRes.message,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
