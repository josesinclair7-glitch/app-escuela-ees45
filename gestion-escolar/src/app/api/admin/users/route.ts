import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { isInstitutionalDomain } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { splitName } from "@/lib/pofa-parser";
import { and, asc, desc, eq, ne } from "drizzle-orm";

function normalizeRevista(raw: unknown): "TITULAR" | "PROVISIONAL" | "SUPLENTE" {
  const v = String(raw ?? "").trim().toUpperCase();
  if (v.startsWith("PROV") || v === "P") return "PROVISIONAL";
  if (v.startsWith("SUP") || v === "S") return "SUPLENTE";
  return "TITULAR";
}

function inferRoleFromPositionOrRole(position?: string | null, explicitRole?: string | null): string {
  if (explicitRole && ["conduccion", "docente", "preceptor", "eoe", "familia"].includes(explicitRole)) {
    return explicitRole;
  }
  const p = String(position ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  if (p.includes("DIRECTOR") || p.includes("SECRETAR") || p.includes("CONDUCCION")) return "conduccion";
  if (p.includes("PRECEPT")) return "preceptor";
  if (p.includes("EOE") || p.includes("ORIENTADOR")) return "eoe";
  return "docente";
}

export async function GET(req: Request) {
  try {
    await requireUser(["conduccion"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const includeAudit = searchParams.get("audit") === "true";

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    const sections = activeCycle
      ? await db
          .select()
          .from(schema.sections)
          .where(eq(schema.sections.schoolYearId, activeCycle.id))
          .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber))
      : [];

    const users = await db.select().from(schema.users).orderBy(desc(schema.users.createdAt));
    const userSections = await db.select().from(schema.userSections);
    const substitutions = await db
      .select()
      .from(schema.preceptorSubstitutions)
      .orderBy(desc(schema.preceptorSubstitutions.createdAt));

    const userMap = new Map(users.map((u) => [u.id, u]));
    const preceptorSubstitutions = substitutions.map((s) => ({
      ...s,
      titularName: userMap.get(s.titularUserId)?.name ?? "-",
      titularEmail: userMap.get(s.titularUserId)?.email ?? "-",
      substituteName: userMap.get(s.substituteUserId)?.name ?? "-",
      substituteEmail: userMap.get(s.substituteUserId)?.email ?? "-",
    }));

    // Fase 6 Módulo 5 + Fase 17 Módulo 2: Listado unificado en un único Cuadro Maestro (Personal + Usuarios + Correos @abc.gob.ar)
    const allStaff = await db
      .select()
      .from(schema.staff)
      .where(ne(schema.staff.status, "eliminado"))
      .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    // Construir Cuadro Maestro Unificado (Staff + Users no eliminados/revocados)
    const linkedUserIds = new Set<string>();
    const userByStaffId = new Map<string, (typeof users)[number]>();
    const userByEmail = new Map<string, (typeof users)[number]>();
    for (const u of users) {
      if (u.staffId && !userByStaffId.has(u.staffId)) userByStaffId.set(u.staffId, u);
      if (u.email) userByEmail.set(u.email.toLowerCase(), u);
    }

    const masterPersonnel: any[] = [];
    for (const st of allStaff) {
      const matchedUser =
        userByStaffId.get(st.id) ?? (st.email ? userByEmail.get(st.email.toLowerCase()) : undefined) ?? null;
      if (matchedUser) linkedUserIds.add(matchedUser.id);
      const effRole = matchedUser?.role ?? inferRoleFromPositionOrRole(st.position, null);
      const mySecs = matchedUser
        ? userSections.filter((us) => us.userId === matchedUser.id).map((us) => us.sectionId)
        : [];
      masterPersonnel.push({
        rowKey: `staff:${st.id}`,
        staffId: st.id,
        userId: matchedUser?.id ?? null,
        lastName: st.lastName,
        firstName: st.firstName,
        displayName: `${st.lastName}${st.firstName ? `, ${st.firstName}` : ""}`,
        dni: st.dni ?? "",
        email: matchedUser?.email ?? st.email ?? "",
        role: effRole,
        position: st.position || effRole.toUpperCase(),
        revista: normalizeRevista(st.revista),
        accountStatus: matchedUser ? matchedUser.status : st.email ? "pendiente" : "sin_correo",
        canEditApp: st.canEditApp !== false,
        sectionIds: mySecs,
      });
    }

    for (const u of users) {
      if (linkedUserIds.has(u.id)) continue;
      if (u.status === "revocado") continue;
      const sp = splitName(u.name);
      const mySecs = userSections.filter((us) => us.userId === u.id).map((us) => us.sectionId);
      masterPersonnel.push({
        rowKey: `user:${u.id}`,
        staffId: u.staffId ?? null,
        userId: u.id,
        lastName: sp.lastName,
        firstName: sp.firstName,
        displayName: u.name,
        dni: "",
        email: u.email,
        role: u.role,
        position: u.role === "familia" ? "FAMILIA" : u.role.toUpperCase(),
        revista: u.role === "familia" ? "—" : "TITULAR",
        accountStatus: u.status,
        canEditApp: u.status === "activo",
        sectionIds: mySecs,
      });
    }

    masterPersonnel.sort((a, b) => a.displayName.localeCompare(b.displayName, "es"));

    const activeTeacherAsgs = activeCycle
      ? await db
          .select({
            assignmentId: schema.teachingAssignments.id,
            staffId: schema.teachingAssignments.staffId,
            hasSubstitute: schema.teachingAssignments.hasSubstitute,
            substituteStaffId: schema.teachingAssignments.substituteStaffId,
            subjectName: schema.subjects.name,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
          })
          .from(schema.teachingAssignments)
          .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
          .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
          .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
          .where(
            and(
              eq(schema.courseSubjects.schoolYearId, activeCycle.id),
              eq(schema.teachingAssignments.active, true),
            ),
          )
      : [];

    const teacherSubsMap = new Map<
      string,
      {
        key: string;
        titularStaffId: string;
        titularName: string;
        titularEmail: string | null;
        substituteStaffId: string;
        substituteName: string;
        substituteEmail: string | null;
        courses: string[];
        assignmentIds: string[];
      }
    >();
    for (const a of activeTeacherAsgs) {
      if (!a.hasSubstitute || !a.substituteStaffId) continue;
      const key = `${a.staffId}::${a.substituteStaffId}`;
      const titular = staffMap.get(a.staffId);
      const sub = staffMap.get(a.substituteStaffId);
      const label = `${a.yearLevel}°${a.divisionLetter} ${a.subjectName}`;
      const existing = teacherSubsMap.get(key);
      if (existing) {
        if (!existing.courses.includes(label)) existing.courses.push(label);
        existing.assignmentIds.push(a.assignmentId);
      } else {
        teacherSubsMap.set(key, {
          key,
          titularStaffId: a.staffId,
          titularName: titular ? `${titular.lastName}, ${titular.firstName}` : "-",
          titularEmail: titular?.email ?? null,
          substituteStaffId: a.substituteStaffId,
          substituteName: sub ? `${sub.lastName}, ${sub.firstName}` : "-",
          substituteEmail: sub?.email ?? null,
          courses: [label],
          assignmentIds: [a.assignmentId],
        });
      }
    }

    const settingsList = await db.select().from(schema.settings);
    const audit = includeAudit
      ? await db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.createdAt)).limit(150)
      : [];

    return NextResponse.json({
      users,
      masterPersonnel,
      sections,
      userSections,
      preceptorSubstitutions,
      staff: allStaff,
      teacherSubstitutions: [...teacherSubsMap.values()],
      settings: settingsList,
      audit,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireUser(["conduccion"]);
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const rawName = String(body.name ?? "").trim();
    const spName = splitName(rawName || `${body.lastName ?? ""}, ${body.firstName ?? ""}`);
    const lastName = String(body.lastName ?? spName.lastName ?? "").trim().toUpperCase();
    const firstName = String(body.firstName ?? spName.firstName ?? "").trim();
    const displayName = rawName || `${lastName}${firstName ? `, ${firstName}` : ""}`;
    const position = String(body.position ?? body.role ?? "DOCENTE").trim().toUpperCase();
    const role = inferRoleFromPositionOrRole(position, body.role ? String(body.role) : null);
    const revista = normalizeRevista(body.revista);
    const dni = body.dni ? String(body.dni).replace(/\D/g, "") || null : null;
    const sectionIds: string[] = Array.isArray(body.sectionIds) ? body.sectionIds : [];

    if (!displayName) return NextResponse.json({ error: "Apellido y nombre requeridos" }, { status: 400 });
    if (role === "familia" && !email) {
      return NextResponse.json({ error: "El correo es obligatorio para cuentas de Familia" }, { status: 400 });
    }

    // Validación estricta de dominio institucional @abc.gob.ar para perfiles no familiares
    if (role !== "familia" && email && !isInstitutionalDomain(email)) {
      return NextResponse.json(
        { error: "Los usuarios institucionales (Docentes, Preceptores, Bibliotecaria, EOE y Conducción) deben utilizar una cuenta @abc.gob.ar" },
        { status: 400 },
      );
    }

    if (role === "preceptor" && sectionIds.length > 2) {
      return NextResponse.json(
        { error: "Un preceptor puede tener asignados como máximo 2 cursos." },
        { status: 400 },
      );
    }

    const db = await getDb();
    let staffId: string | null = body.staffId || null;

    if (role !== "familia" && !staffId) {
      const [createdStaff] = await db
        .insert(schema.staff)
        .values({
          lastName: lastName || displayName.toUpperCase(),
          firstName,
          dni,
          email: email || null,
          position,
          revista,
          canEditApp: true,
          status: "activo",
          source: "manual",
        })
        .returning();
      staffId = createdStaff.id;
    }

    let createdUser = null;
    if (email) {
      const [existingU] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
      if (existingU) {
        const [upd] = await db
          .update(schema.users)
          .set({
            name: displayName,
            role,
            status: body.status ?? "activo",
            staffId: staffId ?? existingU.staffId,
          })
          .where(eq(schema.users.id, existingU.id))
          .returning();
        createdUser = upd;
      } else {
        const [ins] = await db
          .insert(schema.users)
          .values({
            email,
            name: displayName,
            role,
            status: body.status ?? "activo",
            staffId,
            createdBy: admin.id,
          })
          .returning();
        createdUser = ins;
      }

      if (createdUser && sectionIds.length > 0) {
        await db.delete(schema.userSections).where(eq(schema.userSections.userId, createdUser.id));
        for (const sid of sectionIds) {
          await db.insert(schema.userSections).values({ userId: createdUser.id, sectionId: sid }).onConflictDoNothing();
        }
      }
    }

    await recordAudit({
      userId: admin.id,
      userEmail: admin.email,
      role: admin.role,
      action: "admin.master_personnel.create",
      entity: "staff_users",
      entityId: createdUser?.id ?? staffId ?? undefined,
      after: { displayName, email: email || null, role, position, revista, sectionIds },
    });

    return NextResponse.json({ user: createdUser, staffId }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    if (body.kind === "setting" && body.key) {
      await db
        .insert(schema.settings)
        .values({ key: body.key, value: body.value, updatedBy: admin.id })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: body.value, updatedBy: admin.id, updatedAt: new Date() },
        });
      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.setting.update",
        entity: "settings",
        entityId: body.key,
        after: body.value,
      });
      return NextResponse.json({ ok: true });
    }

    // Asignación de cursos a Preceptor (máximo 2 cursos)
    if (body.kind === "assign_preceptor_sections") {
      const targetUserId = String(body.userId ?? "");
      const sectionIds: string[] = Array.isArray(body.sectionIds)
        ? Array.from(new Set<string>(body.sectionIds.map((x: unknown) => String(x))))
        : [];
      if (!targetUserId) return NextResponse.json({ error: "userId requerido" }, { status: 400 });
      if (sectionIds.length > 2) {
        return NextResponse.json(
          { error: "Un preceptor puede tener asignados como máximo 2 cursos." },
          { status: 400 },
        );
      }

      const [u] = await db.select().from(schema.users).where(eq(schema.users.id, targetUserId)).limit(1);
      if (!u) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });

      await db.delete(schema.userSections).where(eq(schema.userSections.userId, targetUserId));
      for (const sid of sectionIds) {
        await db.insert(schema.userSections).values({ userId: targetUserId, sectionId: sid }).onConflictDoNothing();
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.preceptor.assign_sections",
        entity: "user_sections",
        entityId: targetUserId,
        after: { sectionIds },
      });

      return NextResponse.json({ ok: true, sectionIds });
    }

    // Designar Preceptor Suplente (mismos accesos y cursos que el titular mientras dure la licencia)
    if (body.kind === "create_preceptor_substitution") {
      const titularUserId = String(body.titularUserId ?? "");
      let substituteUserId = body.substituteUserId ? String(body.substituteUserId) : "";
      const startDate = String(body.startDate || new Date().toISOString().slice(0, 10));
      const endDate = body.endDate ? String(body.endDate) : null;
      const reason = body.reason ? String(body.reason) : "Licencia / suplencia de preceptoría";
      const suspendTitular = Boolean(body.suspendTitular);

      if (!titularUserId) return NextResponse.json({ error: "Seleccione el preceptor titular" }, { status: 400 });

      const [titular] = await db.select().from(schema.users).where(eq(schema.users.id, titularUserId)).limit(1);
      if (!titular) return NextResponse.json({ error: "Preceptor titular no encontrado" }, { status: 404 });

      // Si no se eligió un preceptor existente, crear la cuenta @abc.gob.ar del suplente
      if (!substituteUserId) {
        const subEmail = String(body.substituteEmail ?? "").trim().toLowerCase();
        const subName = String(body.substituteName ?? "").trim();
        if (!subName || !subEmail) {
          return NextResponse.json(
            { error: "Indique el preceptor suplente existente o complete nombre y correo @abc.gob.ar" },
            { status: 400 },
          );
        }
        if (!isInstitutionalDomain(subEmail)) {
          return NextResponse.json(
            { error: "El correo del preceptor suplente debe pertenecer al dominio @abc.gob.ar" },
            { status: 400 },
          );
        }

        const [existingSub] = await db.select().from(schema.users).where(eq(schema.users.email, subEmail)).limit(1);
        if (existingSub) {
          await db
            .update(schema.users)
            .set({ role: "preceptor", status: "activo", name: subName || existingSub.name })
            .where(eq(schema.users.id, existingSub.id));
          substituteUserId = existingSub.id;
        } else {
          const [createdSub] = await db
            .insert(schema.users)
            .values({
              email: subEmail,
              name: subName,
              role: "preceptor",
              status: "activo",
              createdBy: admin.id,
            })
            .returning();
          substituteUserId = createdSub.id;
        }
      }

      if (titularUserId === substituteUserId) {
        return NextResponse.json(
          { error: "El preceptor suplente no puede ser el mismo usuario que el titular" },
          { status: 400 },
        );
      }

      const [sub] = await db
        .insert(schema.preceptorSubstitutions)
        .values({
          titularUserId,
          substituteUserId,
          startDate,
          endDate,
          active: true,
          reason,
          createdBy: admin.id,
        })
        .returning();

      if (suspendTitular) {
        await db
          .update(schema.users)
          .set({ status: "suspendido", sessionVersion: titular.sessionVersion + 1 })
          .where(eq(schema.users.id, titularUserId));
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.preceptor.substitution_create",
        entity: "preceptor_substitutions",
        entityId: sub.id,
        after: { titularUserId, substituteUserId, startDate, endDate, suspendTitular },
      });

      return NextResponse.json({ ok: true, substitution: sub }, { status: 201 });
    }

    if (body.kind === "end_preceptor_substitution") {
      const subId = String(body.id ?? "");
      if (!subId) return NextResponse.json({ error: "id de suplencia requerido" }, { status: 400 });
      const today = new Date().toISOString().slice(0, 10);

      const [ended] = await db
        .update(schema.preceptorSubstitutions)
        .set({ active: false, endDate: today })
        .where(eq(schema.preceptorSubstitutions.id, subId))
        .returning();

      if (ended && body.reactivateTitular) {
        await db
          .update(schema.users)
          .set({ status: "activo" })
          .where(eq(schema.users.id, ended.titularUserId));
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.preceptor.substitution_end",
        entity: "preceptor_substitutions",
        entityId: subId,
      });

      return NextResponse.json({ ok: true });
    }

    // Fase 6 Módulo 5A: Suplencias de Docentes (alta y habilitación automática en la app)
    if (body.kind === "create_teacher_substitution") {
      const titularStaffId = String(body.titularStaffId ?? "").trim();
      let substituteStaffId = String(body.substituteStaffId ?? "").trim();
      const substituteName = String(body.substituteName ?? "").trim();
      const substituteEmail = String(body.substituteEmail ?? "").trim().toLowerCase();
      const substituteDni = String(body.substituteDni ?? "").replace(/\D/g, "") || null;
      const disableTitularEdit = Boolean(body.disableTitularEdit);

      if (!titularStaffId) {
        return NextResponse.json({ error: "Debe seleccionar el docente titular" }, { status: 400 });
      }
      const [titular] = await db.select().from(schema.staff).where(eq(schema.staff.id, titularStaffId)).limit(1);
      if (!titular) return NextResponse.json({ error: "Docente titular no encontrado" }, { status: 404 });

      if (!substituteStaffId) {
        if (!substituteName || !substituteEmail) {
          return NextResponse.json(
            { error: "Debe indicar el nombre completo y el correo @abc.gob.ar del docente suplente" },
            { status: 400 },
          );
        }
        if (!isInstitutionalDomain(substituteEmail)) {
          return NextResponse.json(
            { error: "El docente suplente debe utilizar una cuenta institucional @abc.gob.ar" },
            { status: 400 },
          );
        }
        const [existingSubStaff] = await db
          .select()
          .from(schema.staff)
          .where(eq(schema.staff.email, substituteEmail))
          .limit(1);
        if (existingSubStaff) {
          substituteStaffId = existingSubStaff.id;
          await db
            .update(schema.staff)
            .set({ canEditApp: true })
            .where(eq(schema.staff.id, existingSubStaff.id));
        } else {
          const sp = splitName(substituteName);
          const [createdSubStaff] = await db
            .insert(schema.staff)
            .values({
              lastName: sp.lastName.toUpperCase(),
              firstName: sp.firstName,
              dni: substituteDni,
              email: substituteEmail,
              position: "DOCENTE",
              revista: "SUPLENTE",
              canEditApp: true,
              status: "activo",
            })
            .returning();
          substituteStaffId = createdSubStaff.id;
        }

        // Habilitar o actualizar cuenta de acceso en `users`
        const [existingSubUser] = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, substituteEmail))
          .limit(1);
        if (existingSubUser) {
          await db
            .update(schema.users)
            .set({ status: "activo", staffId: substituteStaffId })
            .where(eq(schema.users.id, existingSubUser.id));
        } else {
          await db.insert(schema.users).values({
            email: substituteEmail,
            name: substituteName,
            role: "docente",
            status: "activo",
            staffId: substituteStaffId,
            createdBy: admin.id,
          });
        }
      } else {
        const [subStaff] = await db.select().from(schema.staff).where(eq(schema.staff.id, substituteStaffId)).limit(1);
        if (!subStaff) return NextResponse.json({ error: "Docente suplente no encontrado" }, { status: 404 });
        await db.update(schema.staff).set({ canEditApp: true }).where(eq(schema.staff.id, subStaff.id));
        if (subStaff.email && isInstitutionalDomain(subStaff.email)) {
          const [exU] = await db.select().from(schema.users).where(eq(schema.users.email, subStaff.email)).limit(1);
          if (exU) {
            await db.update(schema.users).set({ status: "activo", staffId: subStaff.id }).where(eq(schema.users.id, exU.id));
          } else {
            await db.insert(schema.users).values({
              email: subStaff.email,
              name: `${subStaff.lastName}, ${subStaff.firstName}`,
              role: "docente",
              status: "activo",
              staffId: subStaff.id,
              createdBy: admin.id,
            });
          }
        }
      }

      if (titularStaffId === substituteStaffId) {
        return NextResponse.json({ error: "El docente suplente no puede ser el mismo que el titular" }, { status: 400 });
      }

      const titularAsgs = await db
        .select()
        .from(schema.teachingAssignments)
        .where(and(eq(schema.teachingAssignments.staffId, titularStaffId), eq(schema.teachingAssignments.active, true)));

      for (const a of titularAsgs) {
        await db
          .update(schema.teachingAssignments)
          .set({ hasSubstitute: true, substituteStaffId })
          .where(eq(schema.teachingAssignments.id, a.id));
      }

      if (disableTitularEdit) {
        await db.update(schema.staff).set({ canEditApp: false }).where(eq(schema.staff.id, titularStaffId));
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.teacher.substitution_create",
        entity: "teaching_assignments",
        entityId: titularStaffId,
        after: { titularStaffId, substituteStaffId, updatedAssignments: titularAsgs.length, disableTitularEdit },
      });

      return NextResponse.json({ ok: true, updatedAssignments: titularAsgs.length }, { status: 201 });
    }

    if (body.kind === "end_teacher_substitution") {
      const titularStaffId = String(body.titularStaffId ?? "");
      const substituteStaffId = String(body.substituteStaffId ?? "");
      if (!titularStaffId || !substituteStaffId) {
        return NextResponse.json({ error: "titularStaffId y substituteStaffId requeridos" }, { status: 400 });
      }
      await db
        .update(schema.teachingAssignments)
        .set({ hasSubstitute: false, substituteStaffId: null })
        .where(
          and(
            eq(schema.teachingAssignments.staffId, titularStaffId),
            eq(schema.teachingAssignments.substituteStaffId, substituteStaffId),
          ),
        );
      if (body.reactivateTitular) {
        await db.update(schema.staff).set({ canEditApp: true }).where(eq(schema.staff.id, titularStaffId));
      }
      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.teacher.substitution_end",
        entity: "teaching_assignments",
        entityId: titularStaffId,
        after: { substituteStaffId },
      });
      return NextResponse.json({ ok: true });
    }

    // Fase 17 Módulo 2: Edición integral desde el Cuadro Maestro Unificado (Titular, Provisional, Suplente)
    if (body.kind === "update_master_personnel") {
      let staffId = body.staffId ? String(body.staffId) : null;
      let userId = body.userId ? String(body.userId) : null;
      const rawName = String(body.displayName ?? "").trim();
      const sp = splitName(rawName || `${body.lastName ?? ""}, ${body.firstName ?? ""}`);
      const lastName = String(body.lastName ?? sp.lastName ?? "").trim().toUpperCase();
      const firstName = String(body.firstName ?? sp.firstName ?? "").trim();
      const displayName = rawName || `${lastName}${firstName ? `, ${firstName}` : ""}`;
      const newEmail = String(body.email ?? "").trim().toLowerCase();
      const position = String(body.position ?? "DOCENTE").trim().toUpperCase();
      const role = inferRoleFromPositionOrRole(position, body.role ? String(body.role) : null);
      const revista = normalizeRevista(body.revista);
      const dni = body.dni !== undefined ? String(body.dni ?? "").replace(/\D/g, "") || null : undefined;
      const nextStatus = body.accountStatus && ["activo", "suspendido", "revocado"].includes(body.accountStatus)
        ? body.accountStatus
        : "activo";
      const sectionIds: string[] | undefined = Array.isArray(body.sectionIds) ? body.sectionIds : undefined;

      if (role !== "familia" && newEmail && !isInstitutionalDomain(newEmail)) {
        return NextResponse.json(
          { error: "El correo institucional debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }
      if (role === "preceptor" && sectionIds && sectionIds.length > 2) {
        return NextResponse.json(
          { error: "Un preceptor puede tener asignados como máximo 2 cursos." },
          { status: 400 },
        );
      }

      if (role !== "familia") {
        if (staffId) {
          await db
            .update(schema.staff)
            .set({
              lastName: lastName || undefined,
              firstName,
              ...(dni !== undefined ? { dni } : {}),
              email: newEmail || null,
              position,
              revista,
              canEditApp: body.canEditApp !== undefined ? Boolean(body.canEditApp) : true,
            })
            .where(eq(schema.staff.id, staffId));
        } else {
          const [insStaff] = await db
            .insert(schema.staff)
            .values({
              lastName: lastName || displayName.toUpperCase(),
              firstName,
              dni: dni ?? null,
              email: newEmail || null,
              position,
              revista,
              canEditApp: body.canEditApp !== undefined ? Boolean(body.canEditApp) : true,
              status: "activo",
              source: "manual",
            })
            .returning();
          staffId = insStaff.id;
        }
      }

      if (userId) {
        await db
          .update(schema.users)
          .set({
            name: displayName,
            ...(newEmail ? { email: newEmail } : {}),
            role,
            staffId,
            status: nextStatus,
          })
          .where(eq(schema.users.id, userId));
      } else if (newEmail) {
        const [exByMail] = await db.select().from(schema.users).where(eq(schema.users.email, newEmail)).limit(1);
        if (exByMail) {
          userId = exByMail.id;
          await db
            .update(schema.users)
            .set({ name: displayName, role, staffId, status: nextStatus })
            .where(eq(schema.users.id, exByMail.id));
        } else {
          const [newU] = await db
            .insert(schema.users)
            .values({
              email: newEmail,
              name: displayName,
              role,
              staffId,
              status: nextStatus,
              createdBy: admin.id,
            })
            .returning();
          userId = newU.id;
        }
      }

      if (userId && sectionIds !== undefined) {
        await db.delete(schema.userSections).where(eq(schema.userSections.userId, userId));
        if (role === "preceptor") {
          for (const sid of sectionIds) {
            await db.insert(schema.userSections).values({ userId, sectionId: sid }).onConflictDoNothing();
          }
        }
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.master_personnel.update",
        entity: "staff_users",
        entityId: staffId ?? userId ?? undefined,
        after: { staffId, userId, displayName, email: newEmail || null, role, position, revista, nextStatus },
      });

      return NextResponse.json({ ok: true, staffId, userId });
    }

    // Fase 6 Módulo 5B: Edición directa del correo institucional @abc.gob.ar de un docente (y alta/actualización automática de usuario)
    if (body.kind === "update_staff_email") {
      const staffId = String(body.staffId ?? "").trim();
      const newEmail = String(body.email ?? "").trim().toLowerCase();
      if (!staffId) return NextResponse.json({ error: "staffId requerido" }, { status: 400 });
      if (newEmail && !isInstitutionalDomain(newEmail)) {
        return NextResponse.json(
          { error: "El correo institucional debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }

      const [beforeStaff] = await db.select().from(schema.staff).where(eq(schema.staff.id, staffId)).limit(1);
      if (!beforeStaff) return NextResponse.json({ error: "Docente no encontrado" }, { status: 404 });

      await db
        .update(schema.staff)
        .set({ email: newEmail || null })
        .where(eq(schema.staff.id, staffId));

      if (newEmail) {
        const [byStaff] = await db.select().from(schema.users).where(eq(schema.users.staffId, staffId)).limit(1);
        const [byEmail] = await db.select().from(schema.users).where(eq(schema.users.email, newEmail)).limit(1);

        if (byEmail && (!byStaff || byEmail.id === byStaff.id)) {
          await db
            .update(schema.users)
            .set({ staffId, status: "activo" })
            .where(eq(schema.users.id, byEmail.id));
        } else if (byStaff && !byEmail) {
          await db
            .update(schema.users)
            .set({ email: newEmail, status: "activo" })
            .where(eq(schema.users.id, byStaff.id));
        } else if (!byEmail) {
          const posUpper = (beforeStaff.position ?? "").toUpperCase();
          const roleFromPos = posUpper.includes("PRECEPT")
            ? "preceptor"
            : posUpper.includes("DIRECTOR") || posUpper.includes("SECRETAR")
              ? "conduccion"
              : posUpper.includes("EOE") || posUpper.includes("ORIENT")
                ? "eoe"
                : "docente";
          await db.insert(schema.users).values({
            email: newEmail,
            name: `${beforeStaff.lastName}, ${beforeStaff.firstName}`,
            role: roleFromPos,
            status: "activo",
            staffId,
            createdBy: admin.id,
          });
        }
      }

      await recordAudit({
        userId: admin.id,
        userEmail: admin.email,
        role: admin.role,
        action: "admin.staff.email_update",
        entity: "staff",
        entityId: staffId,
        before: { email: beforeStaff.email },
        after: { email: newEmail || null },
      });

      return NextResponse.json({ ok: true, email: newEmail || null });
    }

    const { id, role, status, sectionIds } = body;
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const [before] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });

    const nextRole = role ?? before.role;
    if (Array.isArray(sectionIds) && nextRole === "preceptor" && sectionIds.length > 2) {
      return NextResponse.json(
        { error: "Un preceptor puede tener asignados como máximo 2 cursos." },
        { status: 400 },
      );
    }

    const [after] = await db
      .update(schema.users)
      .set({
        role: nextRole,
        status: status ?? before.status,
        revokedAt: status === "revocado" ? new Date() : before.revokedAt,
        sessionVersion:
          status === "suspendido" || status === "revocado" ? before.sessionVersion + 1 : before.sessionVersion,
      })
      .where(eq(schema.users.id, id))
      .returning();

    if (Array.isArray(sectionIds)) {
      await db.delete(schema.userSections).where(eq(schema.userSections.userId, id));
      for (const sid of sectionIds) {
        await db.insert(schema.userSections).values({ userId: id, sectionId: sid }).onConflictDoNothing();
      }
    }

    await recordAudit({
      userId: admin.id,
      userEmail: admin.email,
      role: admin.role,
      action: "admin.user.update",
      entity: "users",
      entityId: id,
      before: { role: before.role, status: before.status },
      after: { role: after.role, status: after.status },
    });

    return NextResponse.json({ user: after });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const admin = await requireUser(["conduccion"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const staffId = searchParams.get("staffId");
    const userId = searchParams.get("userId");

    if (!staffId && !userId) {
      return NextResponse.json({ error: "Se requiere staffId o userId para eliminar el registro" }, { status: 400 });
    }
    if (userId && userId === admin.id) {
      return NextResponse.json({ error: "No puede eliminar su propia cuenta activa de Conducción." }, { status: 400 });
    }

    if (userId) {
      const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
      if (u) {
        await db.delete(schema.userSections).where(eq(schema.userSections.userId, userId));
        await db
          .update(schema.users)
          .set({
            status: "revocado",
            revokedAt: new Date(),
            sessionVersion: u.sessionVersion + 1,
          })
          .where(eq(schema.users.id, userId));
      }
    }

    if (staffId) {
      // Desactivar asignaciones activas donde figuraba y archivar registro sin romper claves foráneas históricas
      await db
        .update(schema.teachingAssignments)
        .set({ active: false })
        .where(eq(schema.teachingAssignments.staffId, staffId));
      await db
        .update(schema.teachingAssignments)
        .set({ hasSubstitute: false, substituteStaffId: null })
        .where(eq(schema.teachingAssignments.substituteStaffId, staffId));
      await db
        .update(schema.staff)
        .set({
          status: "eliminado",
          canEditApp: false,
        })
        .where(eq(schema.staff.id, staffId));

      // También revocar cualquier usuario vinculado por staffId
      await db
        .update(schema.users)
        .set({ status: "revocado", revokedAt: new Date() })
        .where(eq(schema.users.staffId, staffId));
    }

    await recordAudit({
      userId: admin.id,
      userEmail: admin.email,
      role: admin.role,
      action: "admin.master_personnel.delete",
      entity: "staff_users",
      entityId: staffId ?? userId ?? undefined,
      after: { staffId, userId, deleted: true },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
