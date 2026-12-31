import assert from "node:assert/strict";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { openCliDb, schema } from "./db-cli";
import { isEducacionFisicaSubject } from "../src/lib/attendance-closure";

function createRng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const WEEKDAY_ES_BY_UTC_DOW: Record<number, string> = {
  1: "Lunes",
  2: "Martes",
  3: "Miércoles",
  4: "Jueves",
  5: "Viernes",
};

function normalizeWeekday(raw: string | undefined | null): string {
  const s = String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (s.includes("lun")) return "Lunes";
  if (s.includes("mar")) return "Martes";
  if (s.includes("mie")) return "Miércoles";
  if (s.includes("jue")) return "Jueves";
  if (s.includes("vie")) return "Viernes";
  return "Miércoles";
}

function getArgentinaTodayIso(): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date());
}

/**
 * Selecciona ~80 días hábiles distribuidos uniformemente de marzo a diciembre 2026
 * (excluyendo fines de semana, receso invernal y eventos no laborables), asegurando incluir la fecha actual.
 */
function buildSchoolDays2026(excludedGlobalDates: Set<string>, todayIso: string): string[] {
  const allWeekdays: string[] = [];
  const start = new Date(Date.UTC(2026, 2, 2)); // 2026-03-02
  const end = new Date(Date.UTC(2026, 11, 30)); // 2026-12-30

  for (let dt = new Date(start); dt <= end; dt.setUTCDate(dt.getUTCDate() + 1)) {
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = dt.toISOString().slice(0, 10);
    // Receso invernal PBA aproximado (segunda quincena de julio)
    if (iso >= "2026-07-20" && iso <= "2026-07-31") continue;
    if (excludedGlobalDates.has(iso)) continue;
    allWeekdays.push(iso);
  }

  // Tomar ~8 días hábiles representativos por mes (80 jornadas en el ciclo) + asegurar todayIso si es día hábil 2026
  const selected: string[] = [];
  const byMonth = new Map<string, string[]>();
  for (const d of allWeekdays) {
    const ym = d.slice(0, 7);
    const list = byMonth.get(ym) ?? [];
    list.push(d);
    byMonth.set(ym, list);
  }

  for (const [, days] of byMonth) {
    const target = Math.min(8, days.length);
    const step = days.length / target;
    for (let i = 0; i < target; i++) {
      const chosen = days[Math.min(days.length - 1, Math.floor(i * step))];
      if (!selected.includes(chosen)) selected.push(chosen);
    }
  }

  if (todayIso.startsWith("2026-") && !excludedGlobalDates.has(todayIso) && !selected.includes(todayIso)) {
    const [y, m, d] = todayIso.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow >= 1 && dow <= 5) {
      selected.push(todayIso);
    }
  }

  return selected.sort();
}

async function batchInsert<T>(rows: T[], chunkSize: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await fn(rows.slice(i, i + chunkSize));
  }
}

async function main() {
  const { db, close } = await openCliDb();
  try {
    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    assert.ok(activeCycle, "No se encontró ciclo lectivo activo (2026).");

    const preceptorUsers = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.role, "preceptor"));
    const [conduccionUser] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.role, "conduccion"))
      .limit(1);
    const defaultActorId =
      preceptorUsers[0]?.id ?? conduccionUser?.id ?? "00000000-0000-0000-0000-000000000000";

    const dayEvents = await db
      .select()
      .from(schema.schoolDayEvents)
      .where(eq(schema.schoolDayEvents.schoolYearId, activeCycle.id));
    const excludedGlobal = new Set(
      dayEvents.filter((e) => e.sectionId === null).map((e) => e.date),
    );

    const todayIso = getArgentinaTodayIso();
    const schoolDays = buildSchoolDays2026(excludedGlobal, todayIso);

    const sections = await db
      .select()
      .from(schema.sections)
      .where(and(eq(schema.sections.schoolYearId, activeCycle.id), eq(schema.sections.status, "activa")))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    const activeEnrs = await db
      .select({
        studentId: schema.students.id,
        sectionId: schema.enrollments.sectionId,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, activeCycle.id),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      )
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    const csRows = await db
      .select({
        csId: schema.courseSubjects.id,
        sectionId: schema.courseSubjects.sectionId,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        shift: schema.sections.shift,
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
        schedule: schema.teachingAssignments.schedule,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .where(and(eq(schema.courseSubjects.schoolYearId, activeCycle.id), eq(schema.courseSubjects.enabled, true)));

    // Limpiar asistencia previa del ciclo 2026 antes de simular
    const cycleCsIds = [...new Set(csRows.map((c) => c.csId))];
    if (cycleCsIds.length > 0) {
      const oldClasses = await db
        .select({ id: schema.subjectClasses.id })
        .from(schema.subjectClasses)
        .where(inArray(schema.subjectClasses.courseSubjectId, cycleCsIds));
      if (oldClasses.length > 0) {
        await batchInsert(
          oldClasses.map((c) => c.id),
          300,
          async (chunk) => {
            await db
              .delete(schema.attendanceSubject)
              .where(inArray(schema.attendanceSubject.classId, chunk));
          },
        );
        await db
          .delete(schema.subjectClasses)
          .where(inArray(schema.subjectClasses.courseSubjectId, cycleCsIds));
      }
    }
    await db
      .delete(schema.attendanceInstitutional)
      .where(eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id));
    await db
      .delete(schema.teacherScheduleAttendance)
      .where(eq(schema.teacherScheduleAttendance.schoolYearId, activeCycle.id));
    await db.delete(schema.staffAttendance);

    const rng = createRng(20261576);

    // ─────────────────── 1. ASISTENCIA INSTITUCIONAL ESTUDIANTIL (~76% ASISTENCIA) ───────────────────
    // Propensión por estudiante cuyo promedio exacto es 0.76 (40% con 0.87, 40% con 0.75, 20% con 0.56 => 0.348+0.300+0.112 = 0.760)
    const studentPresenceProb = new Map<string, number>();
    for (let i = 0; i < activeEnrs.length; i++) {
      const bucket = i % 5;
      const p = bucket === 0 || bucket === 1 ? 0.87 : bucket === 2 || bucket === 3 ? 0.75 : 0.56;
      studentPresenceProb.set(activeEnrs[i].studentId, p);
    }

    const sectionMap = new Map(sections.map((s) => [s.id, s]));
    const instInserts: (typeof schema.attendanceInstitutional.$inferInsert)[] = [];
    let instPresentOrLate = 0;
    let instAbsent = 0;

    for (const enr of activeEnrs) {
      const sec = sectionMap.get(enr.sectionId);
      if (!sec) continue;
      const pPresent = studentPresenceProb.get(enr.studentId) ?? 0.76;
      const actor =
        preceptorUsers.length > 0
          ? preceptorUsers[sec.yearLevel % preceptorUsers.length].id
          : defaultActorId;

      for (const d of schoolDays) {
        // Respetar suspensiones por curso si existieran
        const secExcluded = dayEvents.some(
          (ev) =>
            ev.date === d &&
            (ev.sectionId === sec.id || (ev.sectionId === null && (ev.shift === "TODOS" || ev.shift === sec.shift))),
        );
        if (secExcluded) continue;

        const roll = rng();
        if (roll < pPresent) {
          const isLate = rng() < 0.06; // Llegada tarde se computa como PRESENTE en Parte Diario y Cierre de Registros
          instPresentOrLate++;
          instInserts.push({
            studentId: enr.studentId,
            sectionId: sec.id,
            schoolYearId: activeCycle.id,
            date: d,
            shift: sec.shift,
            status: isLate ? "tarde" : "presente",
            justified: false,
            recordedBy: actor,
          });
        } else {
          const isJustified = rng() < 0.24;
          instAbsent++;
          instInserts.push({
            studentId: enr.studentId,
            sectionId: sec.id,
            schoolYearId: activeCycle.id,
            date: d,
            shift: sec.shift,
            status: "ausente",
            justified: isJustified,
            justification: isJustified ? "Certificado médico / justificación familiar" : null,
            recordedBy: actor,
          });
        }
      }
    }

    await batchInsert(instInserts, 450, async (chunk) => {
      await db.insert(schema.attendanceInstitutional).values(chunk).onConflictDoNothing();
    });

    // ─────────────────── 2. ASISTENCIA DOCENTE (~85% PRESENTES / ~15% AUSENCIAS) ───────────────────
    // Agrupar días hábiles por día de la semana (Lunes..Viernes)
    const daysByWeekday = new Map<string, string[]>();
    for (const d of schoolDays) {
      const [y, m, day] = d.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
      const wd = WEEKDAY_ES_BY_UTC_DOW[dow] ?? "Miércoles";
      const arr = daysByWeekday.get(wd) ?? [];
      arr.push(d);
      daysByWeekday.set(wd, arr);
    }

    // Deduplicar courseSubjects (tomando su primer docente activo/suplente y sus horarios)
    const uniqueCs = new Map<
      string,
      {
        csId: string;
        sectionId: string;
        subjectName: string;
        subjectCode: string | null;
        shift: string;
        effectiveStaffId: string | null;
        slots: Array<{ dia: string; horario: string; turno: string }>;
      }
    >();

    for (const r of csRows) {
      const effStaff = r.hasSubstitute && r.substituteStaffId ? r.substituteStaffId : r.staffId;
      const rawSlots = Array.isArray(r.schedule) ? (r.schedule as any[]) : [];
      const parsedSlots =
        rawSlots.length > 0
          ? rawSlots.map((sl) => ({
              dia: normalizeWeekday(sl?.dia),
              horario: String(sl?.horario ?? "08:00 a 10:00"),
              turno: String(sl?.turno ?? r.shift),
            }))
          : [{ dia: "Miércoles", horario: r.shift === "MAÑANA" ? "07:30 a 09:30" : "12:30 a 14:30", turno: r.shift }];

      if (!uniqueCs.has(r.csId)) {
        uniqueCs.set(r.csId, {
          csId: r.csId,
          sectionId: r.sectionId,
          subjectName: r.subjectName,
          subjectCode: r.subjectCode,
          shift: r.shift,
          effectiveStaffId: effStaff ?? null,
          slots: parsedSlots,
        });
      }
    }

    const teacherSchedInserts: (typeof schema.teacherScheduleAttendance.$inferInsert)[] = [];
    const staffAttDedup = new Map<string, typeof schema.staffAttendance.$inferInsert>();
    const givenClassPlans: Array<{
      csId: string;
      sectionId: string;
      date: string;
      isEf: boolean;
    }> = [];

    let teacherPresentCount = 0;
    let teacherAbsentCount = 0;

    for (const cs of uniqueCs.values()) {
      const seenCsDate = new Set<string>();
      for (const sl of cs.slots) {
        const matchingDates = daysByWeekday.get(sl.dia) ?? [];
        for (const d of matchingDates) {
          const isTeacherAbsent = rng() < 0.15; // ~15% ausencias docentes
          const status = isTeacherAbsent ? "ausente" : "presente";
          if (isTeacherAbsent) teacherAbsentCount++;
          else teacherPresentCount++;

          teacherSchedInserts.push({
            schoolYearId: activeCycle.id,
            sectionId: cs.sectionId,
            courseSubjectId: cs.csId,
            staffId: cs.effectiveStaffId,
            date: d,
            shift: sl.turno || cs.shift,
            horario: sl.horario,
            status,
            observations: isTeacherAbsent ? "Inasistencia registrada por Preceptoría" : null,
            recordedBy: defaultActorId,
          });

          if (cs.effectiveStaffId) {
            const sk = `${cs.effectiveStaffId}::${d}::${sl.turno || cs.shift}`;
            if (!staffAttDedup.has(sk) || isTeacherAbsent) {
              staffAttDedup.set(sk, {
                staffId: cs.effectiveStaffId,
                date: d,
                shift: sl.turno || cs.shift,
                status,
                observations: isTeacherAbsent ? "Ausencia en bloque horario" : null,
                recordedBy: defaultActorId,
              });
            }
          }

          if (!isTeacherAbsent && !seenCsDate.has(d)) {
            seenCsDate.add(d);
            givenClassPlans.push({
              csId: cs.csId,
              sectionId: cs.sectionId,
              date: d,
              isEf: isEducacionFisicaSubject(cs.subjectName, cs.subjectCode),
            });
          }
        }
      }
    }

    await batchInsert(teacherSchedInserts, 400, async (chunk) => {
      await db.insert(schema.teacherScheduleAttendance).values(chunk).onConflictDoNothing();
    });
    await batchInsert([...staffAttDedup.values()], 400, async (chunk) => {
      await db.insert(schema.staffAttendance).values(chunk).onConflictDoNothing();
    });

    // ─────────────── 3. ASISTENCIA A CLASE POR MATERIA (~76% + EF 0,5 CONTRATURNO) ───────────────
    // Insertar clases efectivamente dictadas (garantizando presencia en 1°C y 2°C)
    const classRowsToInsert = givenClassPlans.map((p) => ({
      courseSubjectId: p.csId,
      date: p.date,
      topic: "Desarrollo curricular según planificación anual",
      recordedBy: defaultActorId,
    }));

    const insertedClasses: Array<{ id: string; courseSubjectId: string; date: string }> = [];
    await batchInsert(classRowsToInsert, 350, async (chunk) => {
      const ret = await db
        .insert(schema.subjectClasses)
        .values(chunk)
        .onConflictDoNothing()
        .returning({
          id: schema.subjectClasses.id,
          courseSubjectId: schema.subjectClasses.courseSubjectId,
          date: schema.subjectClasses.date,
        });
      insertedClasses.push(...ret);
    });

    const studentsBySection = new Map<string, string[]>();
    for (const enr of activeEnrs) {
      const arr = studentsBySection.get(enr.sectionId) ?? [];
      arr.push(enr.studentId);
      studentsBySection.set(enr.sectionId, arr);
    }

    const csMetaById = new Map([...uniqueCs.values()].map((c) => [c.csId, c]));
    const subjAttInserts: (typeof schema.attendanceSubject.$inferInsert)[] = [];
    let classPresentUnits = 0; // En unidades ponderadas (EF: presente=0.5/0.5 o clase regular=1)
    let classTotalUnits = 0;
    let efHalfAbsencesCount = 0;

    for (const cl of insertedClasses) {
      const meta = csMetaById.get(cl.courseSubjectId);
      if (!meta) continue;
      const isEf = isEducacionFisicaSubject(meta.subjectName, meta.subjectCode);
      const stus = studentsBySection.get(meta.sectionId) ?? [];
      for (const sid of stus) {
        const pPres = studentPresenceProb.get(sid) ?? 0.76;
        const present = rng() < pPres;
        const weight = isEf ? 0.5 : 1;
        classTotalUnits += weight;
        if (present) {
          classPresentUnits += weight;
        } else if (isEf) {
          efHalfAbsencesCount++;
        }

        subjAttInserts.push({
          classId: cl.id,
          studentId: sid,
          status: present ? (rng() < 0.05 ? "tarde" : "presente") : "ausente",
          observations: !present && isEf ? "Contraturno Educación Física (0,5 inasistencia)" : null,
          recordedBy: defaultActorId,
        });
      }
    }

    await batchInsert(subjAttInserts, 500, async (chunk) => {
      await db.insert(schema.attendanceSubject).values(chunk).onConflictDoNothing();
    });

    const instTotal = instPresentOrLate + instAbsent;
    const instAttendancePct =
      instTotal > 0 ? Math.round((instPresentOrLate / instTotal) * 1000) / 10 : 0;
    const classAttendancePct =
      classTotalUnits > 0 ? Math.round((classPresentUnits / classTotalUnits) * 1000) / 10 : 0;
    const teacherTotal = teacherPresentCount + teacherAbsentCount;
    const teacherAbsencePct =
      teacherTotal > 0 ? Math.round((teacherAbsentCount / teacherTotal) * 1000) / 10 : 0;
    const teacherPresencePct =
      teacherTotal > 0 ? Math.round((teacherPresentCount / teacherTotal) * 1000) / 10 : 0;

    console.log(
      JSON.stringify(
        {
          ok: true,
          schoolYear: activeCycle.year,
          simulatedSchoolDays: schoolDays.length,
          includesToday: schoolDays.includes(todayIso),
          todayIso,
          studentInstitutionalAttendance: {
            totalRecords: instTotal,
            presentOrLate: instPresentOrLate,
            absent: instAbsent,
            attendancePct: instAttendancePct,
          },
          studentSubjectClassAttendance: {
            totalSubjectClassesGiven: insertedClasses.length,
            totalStudentClassRecords: subjAttInserts.length,
            efHalfAbsenceRecords: efHalfAbsencesCount,
            attendancePct: classAttendancePct,
          },
          teacherScheduleAttendance: {
            totalScheduledBlocks: teacherTotal,
            presentBlocks: teacherPresentCount,
            absentBlocks: teacherAbsentCount,
            presencePct: teacherPresencePct,
            absencePct: teacherAbsencePct,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
