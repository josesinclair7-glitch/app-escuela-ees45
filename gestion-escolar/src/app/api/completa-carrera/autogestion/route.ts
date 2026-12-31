import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import { handleApiError } from "@/lib/rbac";
import {
  getStudentCompletaCarreraOverview,
  normalizeStudentEmail,
  syncStudentEmailAndAccount,
} from "@/lib/student-account";
import { notifyUser } from "@/lib/notifications";
import { recordAudit } from "@/lib/audit";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { and, desc, eq, isNull } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const receiptId = searchParams.get("receiptId");
    const wantPdf = searchParams.get("pdf") === "true";

    // Descarga de Comprobante Oficial PDF de solicitud Completa Carrera
    if (receiptId && wantPdf) {
      const [reqRow] = await db
        .select()
        .from(schema.completaCarreraRequests)
        .where(eq(schema.completaCarreraRequests.id, receiptId))
        .limit(1);

      if (!reqRow) {
        return NextResponse.json({ error: "Comprobante no encontrado" }, { status: 404 });
      }

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const dt = new Date(reqRow.createdAt);
      const fechaStr = dt.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
      const horaStr = dt.toLocaleTimeString("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        hour: "2-digit",
        minute: "2-digit",
      });

      buildInstitutionalPdfHeader(
        doc,
        "COMPROBANTE DE INSCRIPCIÓN — MESAS COMPLETA CARRERA",
        `Solicitud N° ${reqRow.requestCode} · Fecha: ${fechaStr} · Hora: ${horaStr}`,
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(`Estudiante / Egresado: ${reqRow.fullName}`, 14, 38);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.text(
        `DNI: ${reqRow.dni}   |   Correo registrado: ${reqRow.email || "—"}   |   Año de egreso: ${reqRow.graduationYear ?? "—"}`,
        14,
        44,
      );

      const subjects: any[] = Array.isArray(reqRow.requestedSubjects) ? reqRow.requestedSubjects : [];

      autoTable(doc, {
        startY: 50,
        head: [["#", "Materia Solicitada", "Año Curricular", "Estado de Solicitud"]],
        body: subjects.map((s, idx) => [
          String(idx + 1),
          String(s.subjectName ?? ""),
          `${s.yearLevel ?? "—"}° Año`,
          s.status === "mesa_asignada" ? "Mesa Asignada" : "Pendiente de asignación de fecha",
        ]),
        headStyles: PRINT_HEAD_STYLES,
        styles: PRINT_TABLE_STYLES,
      });

      const finalY = ((doc as any).lastAutoTable?.finalY ?? 90) + 10;
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(
        "Conducción asignará día, horario y tribunal examinador. Recibirás la confirmación en tu correo electrónico y en el Portal Estudiante.",
        14,
        finalY,
      );

      addInstitutionalPdfPagination(doc);
      const pdfBytes = Buffer.from(doc.output("arraybuffer"));
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="Comprobante_${reqRow.requestCode}.pdf"`,
        },
      });
    }

    const rawDni = String(searchParams.get("dni") ?? "").replace(/\D/g, "").trim();
    if (!rawDni || rawDni.length < 6) {
      return NextResponse.json({ error: "Ingresá un DNI válido (solo números)." }, { status: 400 });
    }

    const allStudents = await db
      .select({ id: schema.students.id, dni: schema.students.dni })
      .from(schema.students)
      .where(isNull(schema.students.deletedAt));

    const hit = allStudents.find((s) => s.dni.replace(/\D/g, "") === rawDni);
    if (!hit) {
      return NextResponse.json(
        {
          found: false,
          error:
            "No encontramos un registro en el Libro Matriz digital con ese DNI. Si egresaste en años anteriores sin legajo digital, acercate o comunicate con la escuela para tu inscripción histórica.",
        },
        { status: 404 },
      );
    }

    const overview = await getStudentCompletaCarreraOverview(hit.id);
    if (!overview) {
      return NextResponse.json({ found: false, error: "Registro no disponible." }, { status: 404 });
    }

    return NextResponse.json({
      found: true,
      student: overview.student,
      isCompletaCarreraEligible: overview.isCompletaCarreraEligible,
      owedSubjects: overview.owedSubjects,
      assignedBoards: overview.assignedBoards,
      requests: overview.requests,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawDni = String(body.dni ?? "").replace(/\D/g, "").trim();
    const cleanEmail = normalizeStudentEmail(body.email);
    const selectedSubjects: Array<{ subjectId?: string | null; subjectName: string; yearLevel: number }> =
      Array.isArray(body.selectedSubjects) ? body.selectedSubjects : [];

    if (!rawDni || rawDni.length < 6) {
      return NextResponse.json({ error: "DNI inválido." }, { status: 400 });
    }
    if (!cleanEmail) {
      return NextResponse.json(
        { error: "Ingresá un correo electrónico válido para recibir la confirmación de tus mesas." },
        { status: 400 },
      );
    }
    if (selectedSubjects.length === 0) {
      return NextResponse.json(
        { error: "Seleccioná con tilde al menos una materia adeudada para inscribirte." },
        { status: 400 },
      );
    }

    const db = await getDb();
    const allStudents = await db
      .select()
      .from(schema.students)
      .where(isNull(schema.students.deletedAt));

    const stu = allStudents.find((s) => s.dni.replace(/\D/g, "") === rawDni);
    if (!stu) {
      return NextResponse.json({ error: "Estudiante no encontrado por DNI." }, { status: 404 });
    }

    const overview = await getStudentCompletaCarreraOverview(stu.id);
    if (!overview || overview.owedSubjects.length === 0) {
      return NextResponse.json(
        { error: "No registrás materias pendientes de acreditación para Completa Carrera." },
        { status: 400 },
      );
    }

    // Validar y actualizar correo del estudiante + habilitar su cuenta Rol Estudiante
    await syncStudentEmailAndAccount({
      studentId: stu.id,
      email: cleanEmail,
      fullName: `${stu.lastName}, ${stu.firstName}`,
      dni: stu.dni,
    });

    const existingReqs = await db
      .select({ id: schema.completaCarreraRequests.id })
      .from(schema.completaCarreraRequests)
      .orderBy(desc(schema.completaCarreraRequests.createdAt));

    const yearNow = new Date().getFullYear();
    const seq = String(existingReqs.length + 1).padStart(4, "0");
    const requestCode = `MCC-${yearNow}-${seq}-${Math.floor(10 + Math.random() * 89)}`;

    const normalizedReqSubjects = selectedSubjects.map((s) => ({
      subjectId: s.subjectId ?? null,
      subjectName: String(s.subjectName).trim(),
      yearLevel: Number(s.yearLevel) || 6,
      status: "pendiente" as const,
      boardId: null,
      examDate: null,
      examTime: null,
      tribunalNames: [],
    }));

    const [created] = await db
      .insert(schema.completaCarreraRequests)
      .values({
        requestCode,
        studentId: stu.id,
        dni: stu.dni,
        fullName: `${stu.lastName}, ${stu.firstName}`,
        email: cleanEmail,
        graduationYear: overview.student.graduationYear,
        requestedSubjects: normalizedReqSubjects,
        status: "pendiente",
        source: "autogestion",
      })
      .returning();

    // Notificar internamente a Conducción
    const conduccionUsers = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.role, "conduccion"), eq(schema.users.status, "activo")));

    for (const cu of conduccionUsers) {
      await notifyUser({
        userId: cu.id,
        type: "completa_carrera_solicitud",
        title: `Nueva inscripción Completa Carrera (${requestCode})`,
        body: `${stu.lastName}, ${stu.firstName} (DNI ${stu.dni}) solicitó rendir ${normalizedReqSubjects.length} materia(s): ${normalizedReqSubjects.map((m) => m.subjectName).join(", ")}.`,
        link: "/mesas-completa-carrera",
      });
    }

    await recordAudit({
      userEmail: cleanEmail,
      role: "estudiante",
      action: "completa_carrera.self_register",
      entity: "completa_carrera_requests",
      entityId: created.id,
      after: {
        requestCode,
        dni: stu.dni,
        email: cleanEmail,
        subjects: normalizedReqSubjects.map((s) => `${s.subjectName} (${s.yearLevel}°)`),
      },
    });

    return NextResponse.json({
      ok: true,
      receipt: created,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
