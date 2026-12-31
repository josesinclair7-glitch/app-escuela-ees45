import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { generateNextActaCode } from "@/lib/acta-code";
import { generateLegajo } from "@/lib/legajo";
import { normalizeStudentEmail, syncStudentEmailAndAccount } from "@/lib/student-account";
import { sendCompletaCarreraConfirmationEmail } from "@/lib/resend-mesa";
import { notifyUser } from "@/lib/notifications";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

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
  if (parts.length === 1) {
    return { lastName: parts[0].toUpperCase(), firstName: "-" };
  }
  const lastName = parts[parts.length - 1].toUpperCase();
  const firstName = parts.slice(0, -1).join(" ");
  return { lastName, firstName };
}

async function resolveOrCreateSubjectId(params: {
  subjectId?: string | null;
  customSubjectName?: string | null;
  yearLevel: number;
}) {
  const db = await getDb();
  if (params.subjectId) {
    const [found] = await db
      .select()
      .from(schema.subjects)
      .where(eq(schema.subjects.id, params.subjectId))
      .limit(1);
    if (found) return { subjectId: found.id, subjectName: found.name, isCustom: false };
  }

  const cleanCustom = String(params.customSubjectName ?? "").trim();
  if (!cleanCustom) {
    throw new Error("Debe seleccionar una materia del plan o escribir el nombre de la materia histórica.");
  }

  const allSubs = await db
    .select()
    .from(schema.subjects)
    .where(eq(schema.subjects.yearLevel, params.yearLevel));

  const hit = allSubs.find((s) => s.name.trim().toLowerCase() === cleanCustom.toLowerCase());
  if (hit) {
    return { subjectId: hit.id, subjectName: cleanCustom, isCustom: true };
  }

  const [created] = await db
    .insert(schema.subjects)
    .values({
      name: cleanCustom,
      code: "HIS",
      yearLevel: params.yearLevel,
      formation: "Plan Histórico / Completa Carrera",
      status: "inactiva",
      source: "CompletaCarreraHistorico",
    })
    .returning();

  return { subjectId: created.id, subjectName: cleanCustom, isCustom: true };
}

export async function GET() {
  try {
    await requireUser(["conduccion"]);
    const db = await getDb();

    const [requests, boardsRaw, subjects, staffAll] = await Promise.all([
      db
        .select()
        .from(schema.completaCarreraRequests)
        .orderBy(desc(schema.completaCarreraRequests.createdAt)),
      db
        .select({
          id: schema.examBoards.id,
          actaCode: schema.examBoards.actaCode,
          subjectId: schema.examBoards.subjectId,
          subjectName: schema.subjects.name,
          customSubjectName: schema.examBoards.customSubjectName,
          yearLevel: schema.examBoards.yearLevel,
          examDate: schema.examBoards.examDate,
          examTime: schema.examBoards.examTime,
          presidentStaffId: schema.examBoards.presidentStaffId,
          vocal1StaffId: schema.examBoards.vocal1StaffId,
          vocal2StaffId: schema.examBoards.vocal2StaffId,
          status: schema.examBoards.status,
          createdAt: schema.examBoards.createdAt,
        })
        .from(schema.examBoards)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
        .where(eq(schema.examBoards.boardCategory, "completa_carrera"))
        .orderBy(desc(schema.examBoards.examDate), desc(schema.examBoards.createdAt)),
      db
        .select()
        .from(schema.subjects)
        .where(eq(schema.subjects.status, "confirmada"))
        .orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name)),
      db
        .select()
        .from(schema.staff)
        .where(eq(schema.staff.status, "activo"))
        .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName)),
    ]);

    const fallbackSubjects =
      subjects.length > 0
        ? subjects
        : await db.select().from(schema.subjects).orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name));

    const staffMap = new Map(staffAll.map((s) => [s.id, `${s.lastName}, ${s.firstName}`.trim()]));
    const boardIds = boardsRaw.map((b) => b.id);
    const boardStudents = boardIds.length
      ? await db
          .select({
            id: schema.examBoardStudents.id,
            boardId: schema.examBoardStudents.boardId,
            studentId: schema.students.id,
            dni: schema.students.dni,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            email: schema.students.email,
            isHistoricalExternal: schema.students.isHistoricalExternal,
            graduationYear: schema.students.graduationYear,
            condition: schema.examBoardStudents.condition,
            finalGrade: schema.examBoardStudents.finalGrade,
          })
          .from(schema.examBoardStudents)
          .innerJoin(schema.students, eq(schema.students.id, schema.examBoardStudents.studentId))
          .where(inArray(schema.examBoardStudents.boardId, boardIds))
      : [];

    const boards = boardsRaw.map((b) => {
      const tribunalNames = [b.presidentStaffId, b.vocal1StaffId, b.vocal2StaffId]
        .filter((sid): sid is string => Boolean(sid))
        .map((sid) => staffMap.get(sid) ?? "Docente");
      return {
        ...b,
        displaySubjectName: b.customSubjectName || b.subjectName,
        tribunalNames,
        students: boardStudents.filter((st) => st.boardId === b.id),
      };
    });

    return NextResponse.json({
      requests,
      boards,
      subjects: fallbackSubjects,
      staff: staffAll,
      resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    const fallbackCycles = !activeCycle
      ? await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year)).limit(1)
      : [];
    const targetCycle = activeCycle ?? fallbackCycles[0];
    if (!targetCycle) {
      return NextResponse.json({ error: "No hay ciclo lectivo configurado." }, { status: 400 });
    }

    const staffAll = await db.select().from(schema.staff);
    const staffMap = new Map(staffAll.map((s) => [s.id, `${s.lastName}, ${s.firstName}`.trim()]));

    // ─────────────── CASO A: GENERAR MESA DESDE SOLICITUD(ES) AUTOGESTIONADAS ───────────────
    if (body.kind === "assign_board") {
      const items: Array<{
        requestId: string;
        subjectName: string;
        subjectId?: string | null;
        yearLevel: number;
      }> = Array.isArray(body.items) ? body.items : [];
      const examDate = String(body.examDate ?? "").trim();
      const examTime = String(body.examTime ?? "08:00").trim();
      const presidentStaffId = body.presidentStaffId ? String(body.presidentStaffId) : null;
      const vocal1StaffId = body.vocal1StaffId ? String(body.vocal1StaffId) : null;
      const vocal2StaffId = body.vocal2StaffId ? String(body.vocal2StaffId) : null;

      if (items.length === 0 || !examDate || !presidentStaffId) {
        return NextResponse.json(
          { error: "Seleccioná al menos una solicitud, la fecha y al menos 1 docente para conformar la mesa." },
          { status: 400 },
        );
      }

      const first = items[0];
      const resolvedSubj = await resolveOrCreateSubjectId({
        subjectId: first.subjectId,
        customSubjectName: first.subjectName,
        yearLevel: Number(first.yearLevel) || 6,
      });

      const { actaSequence, actaCode } = await generateNextActaCode(db, {
        schoolYearId: targetCycle.id,
        cycleYear: targetCycle.year,
        subjectId: resolvedSubj.subjectId,
        yearLevel: Number(first.yearLevel) || 6,
      });

      const [board] = await db
        .insert(schema.examBoards)
        .values({
          schoolYearId: targetCycle.id,
          period: "COMPLETA_CARRERA",
          boardCategory: "completa_carrera",
          subjectId: resolvedSubj.subjectId,
          customSubjectName: resolvedSubj.isCustom ? resolvedSubj.subjectName : null,
          yearLevel: Number(first.yearLevel) || 6,
          actaSequence,
          actaCode,
          examDate,
          examTime,
          presidentStaffId,
          vocal1StaffId: vocal1StaffId && vocal1StaffId !== presidentStaffId ? vocal1StaffId : null,
          vocal2StaffId:
            vocal2StaffId && vocal2StaffId !== presidentStaffId && vocal2StaffId !== vocal1StaffId
              ? vocal2StaffId
              : null,
          status: "abierta",
          createdBy: user.id,
        })
        .returning();

      const tribunalNames = [board.presidentStaffId, board.vocal1StaffId, board.vocal2StaffId]
        .filter((sid): sid is string => Boolean(sid))
        .map((sid) => staffMap.get(sid) ?? "Docente");

      const emailNotices: string[] = [];

      for (const it of items) {
        const [reqRow] = await db
          .select()
          .from(schema.completaCarreraRequests)
          .where(eq(schema.completaCarreraRequests.id, it.requestId))
          .limit(1);
        if (!reqRow) continue;

        await db
          .insert(schema.examBoardStudents)
          .values({
            boardId: board.id,
            studentId: reqRow.studentId,
            condition: "PENDIENTE",
            isManual: true,
          })
          .onConflictDoNothing();

        const reqSubjects: any[] = Array.isArray(reqRow.requestedSubjects) ? reqRow.requestedSubjects : [];
        const updatedSubjects = reqSubjects.map((rs) => {
          if (
            String(rs.subjectName).trim().toLowerCase() === String(it.subjectName).trim().toLowerCase() &&
            Number(rs.yearLevel) === Number(it.yearLevel)
          ) {
            return {
              ...rs,
              status: "mesa_asignada",
              boardId: board.id,
              actaCode,
              examDate,
              examTime,
              tribunalNames,
            };
          }
          return rs;
        });

        const allAssigned = updatedSubjects.every((rs) => rs.status === "mesa_asignada");
        await db
          .update(schema.completaCarreraRequests)
          .set({
            requestedSubjects: updatedSubjects,
            status: allAssigned ? "mesa_asignada" : "parcial",
            updatedAt: new Date(),
          })
          .where(eq(schema.completaCarreraRequests.id, reqRow.id));

        // Notificación interna en panel del rol Estudiante
        const [stuUser] = await db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(and(eq(schema.users.studentId, reqRow.studentId), eq(schema.users.role, "estudiante")))
          .limit(1);

        if (stuUser) {
          await notifyUser({
            userId: stuUser.id,
            type: "mesa_completa_carrera_confirmada",
            title: `Mesa Confirmada: ${resolvedSubj.subjectName} (${board.yearLevel}° Año)`,
            body: `Día: ${examDate} · Horario: ${examTime} · Tribunal: ${tribunalNames.join(" / ")} · Estado: Confirmada.`,
            link: "/estudiante",
          });
        }

        // Envío real por Resend (o fallback seguro)
        const mailRes = await sendCompletaCarreraConfirmationEmail({
          email: reqRow.email,
          nombre: reqRow.fullName,
          materia: `${resolvedSubj.subjectName} (${board.yearLevel}° Año)`,
          fecha: examDate,
          hora: examTime,
          docentes: tribunalNames,
        });
        emailNotices.push(mailRes.message);
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "completa_carrera.assign_board",
        entity: "exam_boards",
        entityId: board.id,
        after: { actaCode, subject: resolvedSubj.subjectName, examDate, examTime, tribunalNames, count: items.length },
      });

      return NextResponse.json({
        ok: true,
        board,
        actaCode,
        emailMessage: emailNotices[0] ?? "Mesa confirmada.",
      });
    }

    // ─────────────── CASO B: CARGA MANUAL DE EGRESADO HISTÓRICO / EXTERNO ───────────────
    if (body.kind === "manual_historical") {
      const fullNameRaw = String(body.fullName ?? "").trim();
      const rawDni = String(body.dni ?? "").replace(/\D/g, "").trim();
      const gradYear = body.graduationYear ? Number(body.graduationYear) : null;
      const cleanEmail = normalizeStudentEmail(body.email);
      const yearLevel = Math.min(6, Math.max(1, Number(body.yearLevel) || 6));
      const subjectMode = body.subjectMode === "custom" ? "custom" : "plan";
      const examDate = String(body.examDate ?? "").trim();
      const examTime = String(body.examTime ?? "08:00").trim();
      const presidentStaffId = body.presidentStaffId ? String(body.presidentStaffId) : null;
      const vocal1StaffId = body.vocal1StaffId ? String(body.vocal1StaffId) : null;
      const vocal2StaffId = body.vocal2StaffId ? String(body.vocal2StaffId) : null;

      if (!fullNameRaw || !rawDni || rawDni.length < 6 || !examDate || !presidentStaffId) {
        return NextResponse.json(
          { error: "Completá Nombre y Apellido, DNI, Fecha y al menos 1 docente del tribunal." },
          { status: 400 },
        );
      }

      const resolvedSubj = await resolveOrCreateSubjectId({
        subjectId: subjectMode === "plan" ? body.subjectId : null,
        customSubjectName: subjectMode === "custom" ? body.customSubjectName : null,
        yearLevel,
      });

      // Buscar si el egresado ya existe por DNI; si no, crearlo con isHistoricalExternal = true (SIN matrícula regular)
      const allStudents = await db
        .select()
        .from(schema.students)
        .where(isNull(schema.students.deletedAt));

      let stu = allStudents.find((s) => s.dni.replace(/\D/g, "") === rawDni);
      const { lastName, firstName } = splitFullName(fullNameRaw);

      if (!stu) {
        const legInfo = await generateLegajo(lastName, gradYear || targetCycle.year);
        const [createdStu] = await db
          .insert(schema.students)
          .values({
            legajo: `HIST-${legInfo.legajo}`,
            legajoYear: legInfo.legajoYear,
            legajoNumber: legInfo.legajoNumber,
            lastName,
            firstName,
            dni: rawDni,
            email: cleanEmail,
            status: "completa_carrera",
            graduationYear: gradYear,
            isHistoricalExternal: true,
            source: "CompletaCarreraHistorico",
          })
          .returning();
        stu = createdStu;
      } else if (gradYear && !stu.graduationYear) {
        await db
          .update(schema.students)
          .set({ graduationYear: gradYear, updatedAt: new Date() })
          .where(eq(schema.students.id, stu.id));
      }

      if (cleanEmail) {
        await syncStudentEmailAndAccount({
          studentId: stu.id,
          email: cleanEmail,
          fullName: `${stu.lastName}, ${stu.firstName}`,
          dni: stu.dni,
        });
      }

      const { actaSequence, actaCode } = await generateNextActaCode(db, {
        schoolYearId: targetCycle.id,
        cycleYear: targetCycle.year,
        subjectId: resolvedSubj.subjectId,
        yearLevel,
      });

      const [board] = await db
        .insert(schema.examBoards)
        .values({
          schoolYearId: targetCycle.id,
          period: "COMPLETA_CARRERA",
          boardCategory: "completa_carrera",
          subjectId: resolvedSubj.subjectId,
          customSubjectName: subjectMode === "custom" ? resolvedSubj.subjectName : null,
          yearLevel,
          actaSequence,
          actaCode,
          examDate,
          examTime,
          presidentStaffId,
          vocal1StaffId: vocal1StaffId && vocal1StaffId !== presidentStaffId ? vocal1StaffId : null,
          vocal2StaffId:
            vocal2StaffId && vocal2StaffId !== presidentStaffId && vocal2StaffId !== vocal1StaffId
              ? vocal2StaffId
              : null,
          status: "abierta",
          observations: "Mesa Completa Carrera — Egresado histórico / Carga manual",
          createdBy: user.id,
        })
        .returning();

      await db
        .insert(schema.examBoardStudents)
        .values({
          boardId: board.id,
          studentId: stu.id,
          condition: "PENDIENTE",
          isManual: true,
          observations: "Egresado histórico / Carga manual",
        })
        .onConflictDoNothing();

      const tribunalNames = [board.presidentStaffId, board.vocal1StaffId, board.vocal2StaffId]
        .filter((sid): sid is string => Boolean(sid))
        .map((sid) => staffMap.get(sid) ?? "Docente");

      // Registrar también en la bandeja de Completa Carrera como Mesa Asignada
      const reqCode = `MCC-HIST-${Date.now().toString().slice(-6)}`;
      await db.insert(schema.completaCarreraRequests).values({
        requestCode: reqCode,
        studentId: stu.id,
        dni: stu.dni,
        fullName: `${stu.lastName}, ${stu.firstName}`,
        email: cleanEmail ?? stu.email,
        graduationYear: gradYear ?? stu.graduationYear,
        requestedSubjects: [
          {
            subjectId: resolvedSubj.subjectId,
            subjectName: resolvedSubj.subjectName,
            yearLevel,
            status: "mesa_asignada",
            boardId: board.id,
            actaCode,
            examDate,
            examTime,
            tribunalNames,
          },
        ],
        status: "mesa_asignada",
        source: "manual_historico",
      });

      const [stuUser] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(and(eq(schema.users.studentId, stu.id), eq(schema.users.role, "estudiante")))
        .limit(1);

      if (stuUser) {
        await notifyUser({
          userId: stuUser.id,
          type: "mesa_completa_carrera_confirmada",
          title: `Mesa Confirmada: ${resolvedSubj.subjectName} (${yearLevel}° Año)`,
          body: `Día: ${examDate} · Horario: ${examTime} · Tribunal: ${tribunalNames.join(" / ")} · Estado: Confirmada.`,
          link: "/estudiante",
        });
      }

      const mailRes = await sendCompletaCarreraConfirmationEmail({
        email: cleanEmail ?? stu.email,
        nombre: `${stu.lastName}, ${stu.firstName}`,
        materia: `${resolvedSubj.subjectName} (${yearLevel}° Año)`,
        fecha: examDate,
        hora: examTime,
        docentes: tribunalNames,
      });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "completa_carrera.manual_historical_board",
        entity: "exam_boards",
        entityId: board.id,
        after: {
          actaCode,
          studentDni: stu.dni,
          studentName: `${stu.lastName}, ${stu.firstName}`,
          subject: resolvedSubj.subjectName,
          yearLevel,
          examDate,
          examTime,
          tribunalNames,
        },
      });

      return NextResponse.json({
        ok: true,
        board,
        actaCode,
        emailMessage: mailRes.message,
      });
    }

    return NextResponse.json({ error: "Operación no reconocida." }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
