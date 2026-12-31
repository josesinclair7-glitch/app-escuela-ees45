import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handleApiError, requireUser } from "@/lib/rbac";
import { isInstitutionalDomain } from "@/lib/auth";
import { getActiveSchoolYear } from "@/lib/annual-grades";
import { recordAudit } from "@/lib/audit";

export const CARGO_CATEGORIES = ["Conducción", "Preceptor", "Bibliotecaria", "EOE"] as const;
export type CargoCategory = (typeof CARGO_CATEGORIES)[number];

export function inferCargoCategoryFromPosition(posRaw: string | null | undefined): CargoCategory | null {
  const p = String(posRaw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  if (!p) return null;
  if (
    p.includes("DIRECTOR") ||
    p.includes("VICEDIRECTOR") ||
    p.includes("SECRETAR") ||
    p.includes("PROSECRETAR") ||
    p.includes("CONDUCCION") ||
    p.includes("JEFE")
  ) {
    return "Conducción";
  }
  if (p.includes("BIBLIOTEC") || p.includes("EMATP")) {
    return "Bibliotecaria";
  }
  if (
    p.includes("EOE") ||
    p.includes("ORIENTADOR") ||
    p.includes("FONOAUDIOL") ||
    p.includes("PSICOLOG") ||
    p.includes("ASISTENTE EDUCACIONAL") ||
    p.includes("ASISTENTE SOCIAL")
  ) {
    return "EOE";
  }
  if (p.includes("PRECEPT")) {
    return "Preceptor";
  }
  return null;
}

export function mapCargoCategoryToAppRole(category: string): "conduccion" | "preceptor" | "eoe" | "docente" {
  if (category === "Conducción") return "conduccion";
  if (category === "Preceptor") return "preceptor";
  if (category === "EOE") return "eoe";
  return "docente"; // Bibliotecaria accede con perfil docente/institucional salvo asignación específica
}

async function ensureUserAccountForStaff(params: {
  staffId: string;
  email: string | null;
  fullName: string;
  category: string;
  actorUserId: string;
}) {
  const cleanEmail = String(params.email ?? "").trim().toLowerCase();
  if (!cleanEmail || !isInstitutionalDomain(cleanEmail)) return false;

  const db = await getDb();
  const targetRole = mapCargoCategoryToAppRole(params.category);
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, cleanEmail)).limit(1);

  if (existing) {
    await db
      .update(schema.users)
      .set({
        name: params.fullName,
        staffId: params.staffId,
        role: existing.role === "conduccion" ? "conduccion" : targetRole,
        status: existing.status === "suspendido" ? "suspendido" : "activo",
      })
      .where(eq(schema.users.id, existing.id));
    return false;
  }

  await db.insert(schema.users).values({
    email: cleanEmail,
    name: params.fullName,
    role: targetRole,
    status: "activo",
    staffId: params.staffId,
    createdBy: params.actorUserId,
  });
  return true;
}

async function seedInitialCargosIfNeeded(schoolYearId: string | null) {
  const db = await getDb();
  const existing = await db.select({ id: schema.staffCargos.id }).from(schema.staffCargos).limit(1);
  if (existing.length > 0) return;

  const allStaff = await db
    .select()
    .from(schema.staff)
    .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));

  for (const st of allStaff) {
    const cat = inferCargoCategoryFromPosition(st.position);
    if (!cat) continue;
    await db.insert(schema.staffCargos).values({
      schoolYearId,
      category: cat,
      cargoName: st.position || cat.toUpperCase(),
      shift: "AMBOS",
      staffId: st.id,
      revista: st.revista && ["TITULAR", "PROVISIONAL", "SUPLENTE", "TITULAR INTERINO"].includes(st.revista.toUpperCase())
        ? st.revista.toUpperCase()
        : "TITULAR",
      hasSubstitute: false,
      active: st.status !== "inactivo",
    });
  }
}

export async function GET() {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const db = await getDb();
    const activeCycle = await getActiveSchoolYear();

    await seedInitialCargosIfNeeded(activeCycle?.id ?? null);

    const [cargosRaw, staffList] = await Promise.all([
      db
        .select()
        .from(schema.staffCargos)
        .orderBy(asc(schema.staffCargos.category), asc(schema.staffCargos.cargoName)),
      db
        .select()
        .from(schema.staff)
        .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName)),
    ]);

    const staffMap = new Map(staffList.map((s) => [s.id, s]));

    const cargos = cargosRaw.map((c) => {
      const titular = c.staffId ? staffMap.get(c.staffId) : null;
      const sub = c.hasSubstitute && c.substituteStaffId ? staffMap.get(c.substituteStaffId) : null;
      return {
        ...c,
        titularName: titular ? `${titular.lastName}, ${titular.firstName}`.trim() : null,
        titularEmail: titular?.email ?? null,
        titularDni: titular?.dni ?? null,
        substituteName: sub ? `${sub.lastName}, ${sub.firstName}`.trim() : null,
        substituteEmail: sub?.email ?? null,
      };
    });

    return NextResponse.json({
      canEdit: user.role === "conduccion",
      categories: CARGO_CATEGORIES,
      cargos,
      staff: staffList,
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
    const activeCycle = await getActiveSchoolYear();

    const category = CARGO_CATEGORIES.includes(body.category) ? (body.category as CargoCategory) : "Preceptor";
    const cargoName = String(body.cargoName ?? category).trim().toUpperCase();
    const shift = ["MAÑANA", "TARDE", "AMBOS"].includes(body.shift) ? body.shift : "MAÑANA";
    const revista = String(body.revista ?? "TITULAR").trim().toUpperCase();
    const scheduleText = body.scheduleText ? String(body.scheduleText).trim() : null;
    const cupof = body.cupof ? String(body.cupof).trim() : null;

    let staffId: string | null = body.staffId ? String(body.staffId) : null;
    if (!staffId && body.newStaff?.lastName) {
      const ns = body.newStaff;
      const email = ns.email ? String(ns.email).trim().toLowerCase() : null;
      if (email && !isInstitutionalDomain(email)) {
        return NextResponse.json(
          { error: "El correo institucional debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }
      const lastName = String(ns.lastName).trim().toUpperCase();
      const firstName = String(ns.firstName ?? "").trim();
      const [createdStaff] = await db
        .insert(schema.staff)
        .values({
          lastName,
          firstName,
          dni: ns.dni ? String(ns.dni).trim() : null,
          cuil: ns.cuil ? String(ns.cuil).trim() : null,
          email,
          phone: ns.phone ? String(ns.phone).trim() : null,
          position: cargoName,
          revista,
          canEditApp: true,
          source: "manual",
        })
        .returning();
      staffId = createdStaff.id;
      await ensureUserAccountForStaff({
        staffId,
        email,
        fullName: `${lastName}${firstName ? `, ${firstName}` : ""}`,
        category,
        actorUserId: user.id,
      });
    } else if (staffId) {
      await db
        .update(schema.staff)
        .set({ position: cargoName, revista })
        .where(eq(schema.staff.id, staffId));
    }

    let substituteStaffId: string | null =
      body.hasSubstitute && body.substituteStaffId ? String(body.substituteStaffId) : null;
    let createdSubstituteAccount = false;

    if (body.hasSubstitute && !substituteStaffId && body.newSubstitute?.lastName) {
      const sub = body.newSubstitute;
      const subEmail = sub.email ? String(sub.email).trim().toLowerCase() : null;
      if (subEmail && !isInstitutionalDomain(subEmail)) {
        return NextResponse.json(
          { error: "El correo del suplente debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }
      const subLast = String(sub.lastName).trim().toUpperCase();
      const subFirst = String(sub.firstName ?? "").trim();
      const [createdSub] = await db
        .insert(schema.staff)
        .values({
          lastName: subLast,
          firstName: subFirst,
          dni: sub.dni ? String(sub.dni).trim() : null,
          cuil: sub.cuil ? String(sub.cuil).trim() : null,
          email: subEmail,
          phone: sub.phone ? String(sub.phone).trim() : null,
          position: `${cargoName} (SUPLENTE)`,
          revista: "SUPLENTE",
          canEditApp: true,
          source: "manual",
        })
        .returning();
      substituteStaffId = createdSub.id;
      createdSubstituteAccount = await ensureUserAccountForStaff({
        staffId: substituteStaffId,
        email: subEmail,
        fullName: `${subLast}${subFirst ? `, ${subFirst}` : ""}`,
        category,
        actorUserId: user.id,
      });
    }

    if (body.hasSubstitute && body.disableTitularEdit && staffId) {
      await db.update(schema.staff).set({ canEditApp: false }).where(eq(schema.staff.id, staffId));
    }

    const [created] = await db
      .insert(schema.staffCargos)
      .values({
        schoolYearId: activeCycle?.id ?? null,
        category,
        cargoName,
        shift,
        staffId,
        revista,
        hasSubstitute: Boolean(body.hasSubstitute && substituteStaffId),
        substituteStaffId,
        scheduleText,
        cupof,
        active: true,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "staff_cargo.create",
      entity: "staff_cargos",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({ ok: true, cargo: created, createdSubstituteAccount }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const id = String(body.id ?? "").trim();
    if (!id) return NextResponse.json({ error: "ID de cargo requerido" }, { status: 400 });

    const db = await getDb();
    const [existing] = await db.select().from(schema.staffCargos).where(eq(schema.staffCargos.id, id)).limit(1);
    if (!existing) return NextResponse.json({ error: "Cargo no encontrado" }, { status: 404 });

    const category =
      body.category && CARGO_CATEGORIES.includes(body.category)
        ? (body.category as CargoCategory)
        : (existing.category as CargoCategory);
    const cargoName = body.cargoName ? String(body.cargoName).trim().toUpperCase() : existing.cargoName;
    const shift = body.shift && ["MAÑANA", "TARDE", "AMBOS"].includes(body.shift) ? body.shift : existing.shift;
    const revista = body.revista ? String(body.revista).trim().toUpperCase() : existing.revista;

    let staffId: string | null = body.staffId !== undefined ? (body.staffId ? String(body.staffId) : null) : existing.staffId;
    if (!staffId && body.newStaff?.lastName) {
      const ns = body.newStaff;
      const email = ns.email ? String(ns.email).trim().toLowerCase() : null;
      if (email && !isInstitutionalDomain(email)) {
        return NextResponse.json(
          { error: "El correo institucional debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }
      const lastName = String(ns.lastName).trim().toUpperCase();
      const firstName = String(ns.firstName ?? "").trim();
      const [createdStaff] = await db
        .insert(schema.staff)
        .values({
          lastName,
          firstName,
          dni: ns.dni ? String(ns.dni).trim() : null,
          cuil: ns.cuil ? String(ns.cuil).trim() : null,
          email,
          phone: ns.phone ? String(ns.phone).trim() : null,
          position: cargoName,
          revista,
          canEditApp: true,
          source: "manual",
        })
        .returning();
      staffId = createdStaff.id;
      await ensureUserAccountForStaff({
        staffId,
        email,
        fullName: `${lastName}${firstName ? `, ${firstName}` : ""}`,
        category,
        actorUserId: user.id,
      });
    }

    const nextHasSub = body.hasSubstitute !== undefined ? Boolean(body.hasSubstitute) : existing.hasSubstitute;
    let substituteStaffId: string | null = nextHasSub
      ? body.substituteStaffId !== undefined
        ? body.substituteStaffId
          ? String(body.substituteStaffId)
          : null
        : existing.substituteStaffId
      : null;
    let createdSubstituteAccount = false;

    if (nextHasSub && !substituteStaffId && body.newSubstitute?.lastName) {
      const sub = body.newSubstitute;
      const subEmail = sub.email ? String(sub.email).trim().toLowerCase() : null;
      if (subEmail && !isInstitutionalDomain(subEmail)) {
        return NextResponse.json(
          { error: "El correo del suplente debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }
      const subLast = String(sub.lastName).trim().toUpperCase();
      const subFirst = String(sub.firstName ?? "").trim();
      const [createdSub] = await db
        .insert(schema.staff)
        .values({
          lastName: subLast,
          firstName: subFirst,
          dni: sub.dni ? String(sub.dni).trim() : null,
          cuil: sub.cuil ? String(sub.cuil).trim() : null,
          email: subEmail,
          phone: sub.phone ? String(sub.phone).trim() : null,
          position: `${cargoName} (SUPLENTE)`,
          revista: "SUPLENTE",
          canEditApp: true,
          source: "manual",
        })
        .returning();
      substituteStaffId = createdSub.id;
      createdSubstituteAccount = await ensureUserAccountForStaff({
        staffId: substituteStaffId,
        email: subEmail,
        fullName: `${subLast}${subFirst ? `, ${subFirst}` : ""}`,
        category,
        actorUserId: user.id,
      });
    }

    if (nextHasSub && body.disableTitularEdit && staffId) {
      await db.update(schema.staff).set({ canEditApp: false }).where(eq(schema.staff.id, staffId));
    } else if (!nextHasSub && existing.hasSubstitute && staffId) {
      await db.update(schema.staff).set({ canEditApp: true }).where(eq(schema.staff.id, staffId));
    }

    const [updated] = await db
      .update(schema.staffCargos)
      .set({
        category,
        cargoName,
        shift,
        staffId,
        revista,
        hasSubstitute: Boolean(nextHasSub && substituteStaffId),
        substituteStaffId,
        scheduleText: body.scheduleText !== undefined ? (body.scheduleText ? String(body.scheduleText).trim() : null) : existing.scheduleText,
        cupof: body.cupof !== undefined ? (body.cupof ? String(body.cupof).trim() : null) : existing.cupof,
        updatedAt: new Date(),
      })
      .where(eq(schema.staffCargos.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "staff_cargo.update",
      entity: "staff_cargos",
      entityId: id,
      before: existing,
      after: updated,
    });

    return NextResponse.json({ ok: true, cargo: updated, createdSubstituteAccount });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "ID de cargo requerido" }, { status: 400 });

    const db = await getDb();
    const [existing] = await db.select().from(schema.staffCargos).where(eq(schema.staffCargos.id, id)).limit(1);
    if (!existing) return NextResponse.json({ error: "Cargo no encontrado" }, { status: 404 });

    await db.delete(schema.staffCargos).where(eq(schema.staffCargos.id, id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "staff_cargo.delete",
      entity: "staff_cargos",
      entityId: id,
      before: existing,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
