/**
 * ESQUEMA DE BASE DE DATOS — GESTIÓN ESCOLAR INTEGRAL
 * PostgreSQL (PGlite en desarrollo local / Supabase PostgreSQL en producción).
 *
 * Principios:
 *  - Integridad referencial en todas las relaciones.
 *  - Nada se borra físicamente si tiene valor histórico: se usan estados y deleted_at.
 *  - Cada ciclo lectivo conserva sus secciones, materias, inscripciones y reglas.
 *  - audit_log es de solo inserción (trigger en migración 0001).
 */
import {
  pgTable, uuid, text, integer, boolean, timestamp, date, jsonb, numeric,
  bigserial, uniqueIndex, index, primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/* ───────────────────────────── INSTITUCIÓN ───────────────────────────── */

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
});

export const schoolYears = pgTable("school_years", {
  id: id(),
  year: integer("year").notNull().unique(),
  status: text("status").notNull().default("planificado"), // planificado | activo | cerrado
  startDate: date("start_date"),
  endDate: date("end_date"),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedBy: uuid("closed_by"),
  notes: text("notes"),
  createdAt: createdAt(),
});

export const sections = pgTable("sections", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  yearLevel: integer("year_level").notNull(), // 1..6
  divisionLetter: text("division_letter").notNull(), // A, B...
  divisionNumber: integer("division_number").notNull(), // A=1, B=2
  shift: text("shift").notNull(), // MAÑANA | TARDE | VESPERTINO
  orientation: text("orientation").notNull().default("Ciencias Sociales"),
  status: text("status").notNull().default("activa"), // activa | cerrada
  createdAt: createdAt(),
}, (t) => [uniqueIndex("sections_unique").on(t.schoolYearId, t.yearLevel, t.divisionLetter)]);

/* ───────────────────────────── USUARIOS ───────────────────────────── */

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(), // siempre en minúsculas
  name: text("name").notNull(),
  role: text("role").notNull(), // conduccion | docente | preceptor | eoe | familia | estudiante
  status: text("status").notNull().default("invitado"), // invitado | activo | suspendido | revocado
  staffId: uuid("staff_id"),
  guardianId: uuid("guardian_id"),
  studentId: uuid("student_id"),
  isTest: boolean("is_test").notNull().default(false),
  preferences: jsonb("preferences").notNull().default(sql`'{}'::jsonb`),
  pushTokens: jsonb("push_tokens").notNull().default(sql`'[]'::jsonb`),
  sessionVersion: integer("session_version").notNull().default(1),
  lastAccessAt: timestamp("last_access_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Secciones a cargo de preceptores (y otros perfiles con alcance por sección). */
export const userSections = pgTable("user_sections", {
  userId: uuid("user_id").notNull().references(() => users.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.sectionId] })]);

/** Suplencias de Preceptoría: otorga al suplente los mismos cursos y accesos que el titular mientras esté activa. */
export const preceptorSubstitutions = pgTable("preceptor_substitutions", {
  id: id(),
  titularUserId: uuid("titular_user_id").notNull().references(() => users.id),
  substituteUserId: uuid("substitute_user_id").notNull().references(() => users.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  active: boolean("active").notNull().default(true),
  reason: text("reason"),
  createdBy: uuid("created_by").notNull(),
  createdAt: createdAt(),
});

/** Acceso temporal / invitado para que un preceptor tome asistencia en cursos de otro preceptor. */
export const preceptorTempAccess = pgTable("preceptor_temp_access", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  sectionId: uuid("section_id").references(() => sections.id), // null = todos los cursos del día
  validDate: date("valid_date").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  active: boolean("active").notNull().default(true),
  reason: text("reason"),
  createdAt: createdAt(),
});

/* ───────────────────────────── PERSONAL / POFA ───────────────────────────── */

export const staff = pgTable("staff", {
  id: id(),
  lastName: text("last_name").notNull(),
  firstName: text("first_name").notNull().default(""),
  dni: text("dni"),
  cuil: text("cuil"),
  birthDate: date("birth_date"),
  email: text("email"),
  position: text("position"), // cargo (Director, Preceptor, Profesor...)
  revista: text("revista"), // situación de revista (T, P, S...)
  phone: text("phone"),
  canEditApp: boolean("can_edit_app").notNull().default(true),
  status: text("status").notNull().default("activo"),
  source: text("source").notNull().default("manual"), // POFA | manual
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [index("staff_cuil_idx").on(t.cuil)]);

export const studyPlans = pgTable("study_plans", {
  id: id(),
  name: text("name").notNull(),
  orientation: text("orientation").notNull(),
  normReference: text("norm_reference"),
  validFromYear: integer("valid_from_year"),
  validToYear: integer("valid_to_year"),
  status: text("status").notNull().default("borrador"), // borrador | vigente | historico
  createdAt: createdAt(),
});

export const subjects = pgTable("subjects", {
  id: id(),
  planId: uuid("plan_id").references(() => studyPlans.id),
  name: text("name").notNull(),
  code: text("code"),
  yearLevel: integer("year_level").notNull(),
  formation: text("formation"), // Ciclo Básico | Formación General | Formación Específica
  weeklyModules: integer("weekly_modules"),
  status: text("status").notNull().default("propuesta"), // propuesta | confirmada | inactiva
  source: text("source").notNull().default("POFA"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("subjects_unique").on(t.planId, t.yearLevel, t.name)]);

/** Materia dictada en una sección en un ciclo lectivo. */
export const courseSubjects = pgTable("course_subjects", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id),
  weeklyModules: integer("weekly_modules"),
  enabled: boolean("enabled").notNull().default(false), // Conducción confirma antes de habilitar
  createdAt: createdAt(),
}, (t) => [uniqueIndex("course_subjects_unique").on(t.sectionId, t.subjectId)]);

export const teachingAssignments = pgTable("teaching_assignments", {
  id: id(),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  staffId: uuid("staff_id").notNull().references(() => staff.id),
  hasSubstitute: boolean("has_substitute").notNull().default(false),
  substituteStaffId: uuid("substitute_staff_id").references(() => staff.id),
  revista: text("revista"),
  modules: integer("modules"),
  schedule: jsonb("schedule").notNull().default(sql`'[]'::jsonb`), // [{dia, desde, hasta}]
  cupof: text("cupof"),
  source: text("source").notNull().default("POFA"),
  pofaImportId: uuid("pofa_import_id"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("ta_staff_idx").on(t.staffId)]);

export const pofaImports = pgTable("pofa_imports", {
  id: id(),
  filename: text("filename").notNull(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  status: text("status").notNull().default("borrador"), // borrador | confirmado | descartado
  rows: jsonb("rows").notNull(), // filas interpretadas, editables antes de confirmar
  summary: jsonb("summary"),
  uploadedBy: uuid("uploaded_by").notNull(),
  confirmedBy: uuid("confirmed_by"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/* ───────────────────────────── ESTUDIANTES ───────────────────────────── */

export const legajoCounters = pgTable("legajo_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

export const students = pgTable("students", {
  id: id(),
  legajo: text("legajo").notNull().unique(), // A1/2026
  legajoYear: integer("legajo_year").notNull(),
  legajoNumber: integer("legajo_number").notNull(),
  lastName: text("last_name").notNull(),
  firstName: text("first_name").notNull(),
  dni: text("dni").notNull().unique(),
  sex: text("sex"),
  birthDate: date("birth_date"),
  nationality: text("nationality"),
  address: text("address"),
  locality: text("locality"),
  phone: text("phone"),
  mobile: text("mobile"),
  email: text("email"),
  entryDate: date("entry_date"),
  status: text("status").notNull().default("regular"), // regular | egresado | pase | baja | eliminado
  academicNotes: text("academic_notes"),
  hasInclusionProject: boolean("has_inclusion_project").notNull().default(false),
  inclusionNotes: text("inclusion_notes"),
  dataUpdated: boolean("data_updated").notNull().default(false),
  dataUpdatedAt: timestamp("data_updated_at", { withTimezone: true }),
  dataUpdatedBy: uuid("data_updated_by"),
  originSchool: text("origin_school"),
  destinationSchool: text("destination_school"),
  exitDate: date("exit_date"),
  graduationYear: integer("graduation_year"),
  isHistoricalExternal: boolean("is_historical_external").notNull().default(false),
  isTest: boolean("is_test").notNull().default(false),
  source: text("source").notNull().default("manual"), // Matriculador | manual | importacion
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: uuid("deleted_by"),
  deleteReason: text("delete_reason"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("students_name_idx").on(t.lastName, t.firstName)]);

export const enrollments = pgTable("enrollments", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  status: text("status").notNull().default("activa"), // activa | finalizada | pase | baja
  condition: text("condition"), // condición de inscripción (Matriculador)
  outcome: text("outcome"), // promociona | permanece | egresa | pendiente_definicion
  startDate: date("start_date"),
  endDate: date("end_date"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("enrollments_student_year").on(t.studentId, t.schoolYearId),
  index("enrollments_section_idx").on(t.sectionId),
]);

export const enrollmentMovements = pgTable("enrollment_movements", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  schoolYearId: uuid("school_year_id").references(() => schoolYears.id),
  type: text("type").notNull(), // inscripcion | reinscripcion | cambio_seccion | pase | egreso | baja | reincorporacion | promocion | permanencia | eliminacion
  fromSectionId: uuid("from_section_id"),
  toSectionId: uuid("to_section_id"),
  date: date("date").notNull(),
  reason: text("reason"),
  otherSchool: text("other_school"),
  userId: uuid("user_id"),
  createdAt: createdAt(),
});

export const guardians = pgTable("guardians", {
  id: id(),
  lastName: text("last_name").notNull(),
  firstName: text("first_name").notNull().default(""),
  dni: text("dni"),
  phone: text("phone"),
  email: text("email"),
  emailValidated: boolean("email_validated").notNull().default(false),
  emailValidatedBy: uuid("email_validated_by"),
  address: text("address"),
  createdAt: createdAt(),
});

export const studentGuardians = pgTable("student_guardians", {
  studentId: uuid("student_id").notNull().references(() => students.id),
  guardianId: uuid("guardian_id").notNull().references(() => guardians.id),
  relationship: text("relationship"),
  isPrimary: boolean("is_primary").notNull().default(false),
  authorizedPickup: boolean("authorized_pickup").notNull().default(false),
  emergencyContact: boolean("emergency_contact").notNull().default(false),
}, (t) => [primaryKey({ columns: [t.studentId, t.guardianId] })]);

/** Vínculo de cuenta familiar ↔ estudiante. Sólo 'aprobado' concede acceso. */
export const familyLinks = pgTable("family_links", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  status: text("status").notNull().default("pendiente"), // pendiente | aprobado | revocado
  requestedBy: uuid("requested_by"),
  approvedBy: uuid("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("family_links_unique").on(t.userId, t.studentId)]);

/* ───────────────────────────── ASISTENCIA ───────────────────────────── */

export const attendanceInstitutional = pgTable("attendance_institutional", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  date: date("date").notNull(),
  shift: text("shift").notNull(),
  status: text("status").notNull(), // presente | ausente | tarde | retiro_anticipado
  justified: boolean("justified").notNull().default(false),
  justification: text("justification"),
  observations: text("observations"),
  recordedBy: uuid("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("att_inst_unique").on(t.studentId, t.date),
  index("att_inst_section_date").on(t.sectionId, t.date),
]);

export const subjectClasses = pgTable("subject_classes", {
  id: id(),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  date: date("date").notNull(),
  topic: text("topic"),
  recordedBy: uuid("recorded_by").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("subject_classes_unique").on(t.courseSubjectId, t.date)]);

export const attendanceSubject = pgTable("attendance_subject", {
  id: id(),
  classId: uuid("class_id").notNull().references(() => subjectClasses.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  status: text("status").notNull(), // presente | ausente | tarde
  observations: text("observations"),
  recordedBy: uuid("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("att_subj_unique").on(t.classId, t.studentId)]);

export const staffAttendance = pgTable("staff_attendance", {
  id: id(),
  staffId: uuid("staff_id").notNull().references(() => staff.id),
  date: date("date").notNull(),
  shift: text("shift").notNull(),
  status: text("status").notNull(), // presente | ausente | tarde | retiro_anticipado | licencia
  license: text("license"),
  observations: text("observations"),
  recordedBy: uuid("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("staff_att_unique").on(t.staffId, t.date, t.shift)]);

export const dailyReports = pgTable("daily_reports", {
  id: id(),
  date: date("date").notNull(),
  shift: text("shift"),
  data: jsonb("data").notNull(),
  observations: text("observations"),
  generatedBy: uuid("generated_by").notNull(),
  createdAt: createdAt(),
});

/* ───────────────────────────── EVALUACIÓN ───────────────────────────── */

export const evaluationPeriods = pgTable("evaluation_periods", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // valoracion_preliminar | cuatrimestre | intensificacion | final
  gradeType: text("grade_type").notNull(), // conceptual | numerica
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: text("status").notNull().default("programado"), // programado | abierto | cerrado
  allSubjects: boolean("all_subjects").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ruleCode: text("rule_code"),
  createdAt: createdAt(),
});

export const periodSubjects = pgTable("period_subjects", {
  periodId: uuid("period_id").notNull().references(() => evaluationPeriods.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
}, (t) => [primaryKey({ columns: [t.periodId, t.courseSubjectId] })]);

export const grades = pgTable("grades", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  periodId: uuid("period_id").notNull().references(() => evaluationPeriods.id),
  numeric: numeric("numeric", { precision: 4, scale: 2 }),
  conceptual: text("conceptual"),
  assessment: text("assessment"), // valoración pedagógica
  observations: text("observations"),
  published: boolean("published").notNull().default(false),
  recordedBy: uuid("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
}, (t) => [uniqueIndex("grades_unique").on(t.studentId, t.courseSubjectId, t.periodId)]);

/** Autorizaciones excepcionales y auditadas para cargar/modificar fuera de período. */
export const gradeExceptions = pgTable("grade_exceptions", {
  id: id(),
  periodId: uuid("period_id").notNull().references(() => evaluationPeriods.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  reason: text("reason").notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  authorizedBy: uuid("authorized_by").notNull(),
  createdAt: createdAt(),
});

/** Resultado de cada materia por estudiante y ciclo (acreditación / pendiente). */
export const subjectOutcomes = pgTable("subject_outcomes", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  courseSubjectId: uuid("course_subject_id").references(() => courseSubjects.id),
  status: text("status").notNull().default("en_curso"), // en_curso | acreditada | pendiente
  finalGrade: numeric("final_grade", { precision: 4, scale: 2 }),
  accreditedAt: date("accredited_at"),
  accreditationInstance: text("accreditation_instance"),
  notes: text("notes"),
  recordedBy: uuid("recorded_by"),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("subject_outcomes_unique").on(t.studentId, t.subjectId, t.schoolYearId)]);

/**
 * Planilla Anual Integral de Calificaciones y Valoraciones (Res. 1650/24 Anexo 5 — Puntos 7, 8, 9 y 12).
 */
export const annualGrades = pgTable("annual_grades", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  c1Prelim: text("c1_prelim"), // TEA | TEP | TED
  c1Close: integer("c1_close"), // 1..10
  c2Prelim: text("c2_prelim"), // TEA | TEP | TED
  c2Intensif1c: text("c2_intensif_1c"), // TEA | TEP | TED | 4..10 | Aprobó | Continúa intensificando
  c2Close: integer("c2_close"), // 1..10
  intensifDic: text("intensif_dic"), // 1..10 | Continúa intensificando (aprueba con 4..10)
  intensifFeb: text("intensif_feb"), // 1..10 | Continúa intensificando (aprueba con 4..10; nota final si pasa a febrero)
  finalGrade: numeric("final_grade", { precision: 4, scale: 2 }), // promedio exacto sin redondeo
  obsC1: text("obs_c1"),
  obsC2: text("obs_c2"),
  recordedBy: uuid("recorded_by").notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("annual_grades_unique").on(t.schoolYearId, t.courseSubjectId, t.studentId),
  index("annual_grades_student_idx").on(t.studentId),
  index("annual_grades_cs_idx").on(t.courseSubjectId),
]);

export const intensifications = pgTable("intensifications", {
  id: id(),
  outcomeId: uuid("outcome_id").notNull().references(() => subjectOutcomes.id),
  periodId: uuid("period_id").references(() => evaluationPeriods.id),
  date: date("date"),
  grade: numeric("grade", { precision: 4, scale: 2 }),
  result: text("result"), // acredita | no_acredita | en_proceso
  notes: text("notes"),
  recordedBy: uuid("recorded_by").notNull(),
  createdAt: createdAt(),
});

/* ───────────────────────── MOTOR DE REGLAS NORMATIVAS ───────────────────────── */

export const academicRules = pgTable("academic_rules", {
  id: id(),
  code: text("code").notNull(),
  schoolYear: integer("school_year").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull(), // evaluacion | asistencia | promocion | alertas | calendario
  normReference: text("norm_reference").notNull(),
  article: text("article"),
  validFrom: date("valid_from").notNull(),
  status: text("status").notNull().default("pendiente_verificacion"), // vigente | pendiente_verificacion | suspendida | derogada
  value: jsonb("value").notNull(),
  version: integer("version").notNull().default(1),
  verifiedSource: text("verified_source"),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("rules_code_year").on(t.code, t.schoolYear)]);

export const academicRuleVersions = pgTable("academic_rule_versions", {
  id: id(),
  ruleId: uuid("rule_id").notNull().references(() => academicRules.id),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  reason: text("reason"),
  changedBy: uuid("changed_by"),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────────── EOE ───────────────────────────── */

export const alerts = pgTable("alerts", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  type: text("type").notNull(), // consecutivas | reiterado | acumuladas | academica | seguimiento
  ruleCode: text("rule_code"),
  severity: text("severity").notNull().default("media"),
  details: jsonb("details"),
  status: text("status").notNull().default("abierta"), // abierta | en_seguimiento | cerrada
  dedupeKey: text("dedupe_key").unique(),
  closedBy: uuid("closed_by"),
  createdAt: createdAt(),
});

export const referrals = pgTable("referrals", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  sectionId: uuid("section_id").references(() => sections.id),
  date: date("date").notNull(),
  reason: text("reason").notNull(),
  description: text("description"),
  priority: text("priority").notNull().default("media"), // baja | media | alta | urgente
  status: text("status").notNull().default("pendiente"), // pendiente | recibida | en_evaluacion | en_intervencion | en_seguimiento | cerrada
  eoeResponse: text("eoe_response"),
  respondedBy: uuid("responded_by"),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull(),
  assignedTo: uuid("assigned_to"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const referralEvents = pgTable("referral_events", {
  id: id(),
  referralId: uuid("referral_id").notNull().references(() => referrals.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  note: text("note"),
  userId: uuid("user_id").notNull(),
  createdAt: createdAt(),
});

/** CONFIDENCIAL: sólo EOE y Conducción. Cada lectura queda registrada. */
export const interventions = pgTable("interventions", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  referralId: uuid("referral_id").references(() => referrals.id),
  date: date("date").notNull(),
  professionalId: uuid("professional_id").notNull(),
  type: text("type").notNull(), // entrevista | reunion_familia | acuerdo | estrategia | seguimiento | acuerdo_institucional | otro
  description: text("description").notNull(),
  agreements: text("agreements"),
  strategies: text("strategies"),
  followUp: text("follow_up"),
  result: text("result"),
  status: text("status").notNull().default("en_seguimiento"), // en_seguimiento | cerrada
  createdAt: createdAt(),
});

/* ───────────────────────────── COMUNICACIÓN ───────────────────────────── */

export const announcements = pgTable("announcements", {
  id: id(),
  senderId: uuid("sender_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  targetType: text("target_type").notNull(), // familia | estudiante | seccion | turno | todas
  targetRef: jsonb("target_ref"),
  attachments: jsonb("attachments").notNull().default(sql`'[]'::jsonb`),
  kind: text("kind").notNull().default("comunicado"), // comunicado | novedad | asistencia_diaria
  createdAt: createdAt(),
});

export const announcementRecipients = pgTable("announcement_recipients", {
  id: id(),
  announcementId: uuid("announcement_id").notNull().references(() => announcements.id),
  userId: uuid("user_id").references(() => users.id),
  guardianId: uuid("guardian_id"),
  studentId: uuid("student_id"),
  email: text("email"),
  deliveryStatus: text("delivery_status").notNull().default("pendiente"), // entregado | pendiente | sin_cuenta
  emailStatus: text("email_status"),
  pushStatus: text("push_status"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("ann_rec_user").on(t.userId)]);

export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("notif_user").on(t.userId, t.readAt)]);

export const documents = pgTable("documents", {
  id: id(),
  area: text("area").notNull(), // normativa | biblioteca
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  storagePath: text("storage_path").notNull(),
  uploadedBy: uuid("uploaded_by").notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const calendarEvents = pgTable("calendar_events", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  title: text("title").notNull(),
  description: text("description"),
  type: text("type").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  shift: text("shift"),
  sectionId: uuid("section_id"),
  visibleToFamilies: boolean("visible_to_families").notNull().default(true),
  reminderDays: integer("reminder_days"),
  source: text("source").notNull().default("institucional"), // oficial | institucional | importado
  sourceReference: text("source_reference"),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
});

/* ───────────────────── EDTE TRAYECTORIAS Y MESAS EXAMINADORAS ───────────────────── */

/**
 * Definición manual y editable de trayectoria por estudiante y materia (Punto 10 y 12).
 * Estados posibles: APROBADA | A_INTENSIFICAR | A_RECURSAR | A_CURSAR_PRIMERA_VEZ | SIN_CURSAR
 */
export const studentTrajectoryDefinitions = pgTable("student_trajectory_definitions", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id),
  yearLevel: integer("year_level").notNull(),
  owedFromPrevious: boolean("owed_from_previous").notNull().default(false),
  edteState: text("edte_state").notNull().default("SIN_CURSAR"),
  recurseCourseSubjectId: uuid("recurse_course_subject_id").references(() => courseSubjects.id),
  notes: text("notes"),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("traj_def_unique").on(t.schoolYearId, t.studentId, t.subjectId),
  index("traj_def_recurse_cs").on(t.recurseCourseSubjectId),
]);

/**
 * Actas de Mesas Examinadoras / Comisiones Evaluadoras para períodos AGOSTO, DICIEMBRE, FEBRERO (Puntos 13 y 14).
 */
export const examBoards = pgTable("exam_boards", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  period: text("period").notNull(), // AGOSTO | DICIEMBRE | FEBRERO | TODOS | COMPLETA_CARRERA
  boardCategory: text("board_category").notNull().default("regular"), // regular | completa_carrera
  subjectId: uuid("subject_id").notNull().references(() => subjects.id),
  customSubjectName: text("custom_subject_name"),
  yearLevel: integer("year_level").notNull(),
  actaSequence: integer("acta_sequence"),
  actaCode: text("acta_code").unique(), // Ej: MTM3°2/26
  examDate: date("exam_date").notNull(),
  examTime: text("exam_time"),
  bookNumber: text("book_number"),
  folioNumber: text("folio_number"),
  presidentStaffId: uuid("president_staff_id").references(() => staff.id),
  vocal1StaffId: uuid("vocal1_staff_id").references(() => staff.id),
  vocal2StaffId: uuid("vocal2_staff_id").references(() => staff.id),
  status: text("status").notNull().default("abierta"), // abierta | cerrada
  observations: text("observations"),
  createdBy: uuid("created_by").notNull(),
  createdAt: createdAt(),
});

export const examBoardStudents = pgTable("exam_board_students", {
  id: id(),
  boardId: uuid("board_id").notNull().references(() => examBoards.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  initialPendingSaberes: text("initial_pending_saberes"),
  agostoGrade: text("agosto_grade"),
  agostoGradedBy: uuid("agosto_graded_by"),
  diciembreGrade: text("diciembre_grade"),
  diciembreGradedBy: uuid("diciembre_graded_by"),
  febreroGrade: text("febrero_grade"),
  febreroGradedBy: uuid("febrero_graded_by"),
  finalGrade: numeric("final_grade", { precision: 4, scale: 2 }),
  finalGradedBy: uuid("final_graded_by"),
  finalPendingSaberes: text("final_pending_saberes"),
  condition: text("condition").notNull().default("PENDIENTE"), // PENDIENTE | APROBADO | DESAPROBADO | AUSENTE
  isManual: boolean("is_manual").notNull().default(false),
  observations: text("observations"),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("exam_board_stu_unique").on(t.boardId, t.studentId)]);

/* ─────── FASE 2: ASISTENCIA DOCENTE POR HORARIO, INCLUSIÓN Y ACTIVIDADES ─────── */

export const teacherScheduleAttendance = pgTable("teacher_schedule_attendance", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  staffId: uuid("staff_id").references(() => staff.id),
  date: date("date").notNull(),
  shift: text("shift").notNull(), // MAÑANA | TARDE
  horario: text("horario").notNull(),
  status: text("status").notNull(), // presente | ausente
  observations: text("observations"),
  recordedBy: uuid("recorded_by").notNull(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("teacher_sched_att_unique").on(t.courseSubjectId, t.date, t.horario),
  index("teacher_sched_att_date_idx").on(t.date, t.shift),
]);

export const studentInclusionDocuments = pgTable("student_inclusion_documents", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  title: text("title").notNull(),
  description: text("description"),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  storagePath: text("storage_path").notNull(),
  uploadedBy: uuid("uploaded_by").notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("stu_inclusion_doc_idx").on(t.studentId)]);

export const teacherActivities = pgTable("teacher_activities", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  targetType: text("target_type").notNull().default("curso"), // curso | estudiante
  studentId: uuid("student_id").references(() => students.id),
  teacherUserId: uuid("teacher_user_id").notNull().references(() => users.id),
  title: text("title").notNull(),
  description: text("description"),
  filename: text("filename"),
  mime: text("mime"),
  size: integer("size"),
  storagePath: text("storage_path"),
  createdAt: createdAt(),
}, (t) => [
  index("teacher_act_cs_idx").on(t.courseSubjectId),
  index("teacher_act_stu_idx").on(t.studentId),
]);

/* ───────────────────────────── LIBRO MATRIZ (FASE 5) ───────────────────────────── */

export const libroMatrizFolios = pgTable("libro_matriz_folios", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id).unique(),
  bookNumber: text("book_number").notNull().default("I"),
  folioNumber: text("folio_number").notNull(),
  birthPlace: text("birth_place").default("Longchamps"),
  birthProvince: text("birth_province").default("Provincia de Bs. As."),
  titleName: text("title_name").default("Bachiller en Ciencias Sociales."),
  jurisdictionalNorm: text("jurisdictional_norm").default("Resolución Conjunta 1650/24"),
  observations: text("observations"),
  issueCity: text("issue_city").default("Longchamps"),
  issueDate: date("issue_date"),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
  createdAt: createdAt(),
});

export const libroMatrizEntries = pgTable("libro_matriz_entries", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  subjectId: uuid("subject_id").references(() => subjects.id),
  yearLevel: integer("year_level").notNull(), // 1..6
  subjectName: text("subject_name").notNull(),
  finalGrade: numeric("final_grade", { precision: 4, scale: 2 }).notNull(),
  condition: text("condition").notNull().default("Regular"), // Regular | Equivalencia
  actaCode: text("acta_code"), // Ej: MTM3°2/26 si fue por mesa examinadora
  approvalMonth: text("approval_month").notNull(), // DIC | FEB | AGO | MAR | NOV...
  approvalYear: integer("approval_year").notNull(), // Ej: 2026 -> DIC 26
  establishment: text("establishment").notNull().default("EN ESTE ESTABLECIMIENTO"),
  sourceType: text("source_type").notNull().default("cursada"), // cursada | intensificacion | mesa_examen | manual
  sourceRefId: text("source_ref_id"),
  manualOverride: boolean("manual_override").notNull().default(false),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("libro_matriz_entry_unique").on(t.studentId, t.yearLevel, t.subjectName),
  index("libro_matriz_stu_idx").on(t.studentId),
]);

/* ───────────── FASE 7: EVENTOS DE JORNADA Y ALERTAS POR UMBRAL (10/20/28) ───────────── */

export const schoolDayEvents = pgTable("school_day_events", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  date: text("date").notNull(), // YYYY-MM-DD
  shift: text("shift").notNull().default("TODOS"), // TODOS | MAÑANA | TARDE
  sectionId: uuid("section_id").references(() => sections.id),
  eventType: text("event_type").notNull(), // suspension_edilicia | ausencia_docentes | lluvia | feriado | asueto | otras_causas
  reason: text("reason"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("school_day_events_cycle_date").on(t.schoolYearId, t.date),
]);

export const absenceThresholdAlerts = pgTable("absence_threshold_alerts", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  threshold: integer("threshold").notNull(), // 10 | 20 | 28
  accumulatedAtTrigger: numeric("accumulated_at_trigger", { precision: 5, scale: 2 }).notNull(),
  announcementId: uuid("announcement_id").references(() => announcements.id),
  triggeredBy: uuid("triggered_by").references(() => users.id),
  triggeredAt: timestamp("triggered_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("absence_threshold_unique").on(t.schoolYearId, t.studentId, t.threshold),
  index("absence_threshold_stu_idx").on(t.studentId),
]);

/* ───────────── FASE 12: ESTUDIANTES PPI (PPI / CUD / DESVINCULADO) ───────────── */

export const studentPpiProfiles = pgTable("student_ppi_profiles", {
  id: id(),
  studentId: uuid("student_id").notNull().unique().references(() => students.id),
  classification: text("classification").notNull().default("PPI"), // PPI | CUD | Desvinculado
  pedagogicalInfo: text("pedagogical_info"),
  integratorTeacherName: text("integrator_teacher_name"),
  integratorTeacherContact: text("integrator_teacher_contact"),
  integratorDays: text("integrator_days"),
  integratorSchedule: text("integrator_schedule"),
  autoDesvinculado: boolean("auto_desvinculado").notNull().default(false),
  desvinculadoClearedAt: timestamp("desvinculado_cleared_at", { withTimezone: true }),
  desvinculadoClearedBy: uuid("desvinculado_cleared_by").references(() => users.id),
  lastStreakEndDate: date("last_streak_end_date"),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: updatedAt(),
  createdAt: createdAt(),
});

export const ppiStudentActivities = pgTable("ppi_student_activities", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id),
  teacherUserId: uuid("teacher_user_id").notNull().references(() => users.id),
  subjectName: text("subject_name"),
  title: text("title").notNull(),
  description: text("description"),
  filename: text("filename"),
  mime: text("mime"),
  size: integer("size"),
  storagePath: text("storage_path"),
  createdAt: createdAt(),
}, (t) => [index("ppi_act_stu_idx").on(t.studentId)]);

/* ───────────── FASE 16: CONFIGURACIÓN DE CARTELES DIARIOS (CONDUCCIÓN) ───────────── */

export const dailyWelcomeMessages = pgTable("daily_welcome_messages", {
  id: id(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  targetType: text("target_type").notNull().default("todos"), // todos | roles | usuario
  targetRoles: jsonb("target_roles").notNull().default(sql`'[]'::jsonb`), // string[]
  targetUserId: uuid("target_user_id").references(() => users.id),
  isGlobalPriority: boolean("is_global_priority").notNull().default(true),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  repeatMode: text("repeat_mode").notNull().default("unica_vez"), // unica_vez | diario | semanal | dias_especificos
  repeatWeekdays: jsonb("repeat_weekdays").notNull().default(sql`'[]'::jsonb`), // number[] (0=Dom..6=Sáb)
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ───────────── FASE 17: CARGOS INSTITUCIONALES (CONDUCCIÓN, PRECEPTOR, BIBLIOTECARIA, EOE) ───────────── */

export const staffCargos = pgTable("staff_cargos", {
  id: id(),
  schoolYearId: uuid("school_year_id").references(() => schoolYears.id),
  category: text("category").notNull(), // Conducción | Preceptor | Bibliotecaria | EOE
  cargoName: text("cargo_name").notNull(),
  shift: text("shift").notNull().default("MAÑANA"), // MAÑANA | TARDE | AMBOS
  staffId: uuid("staff_id").references(() => staff.id),
  revista: text("revista").notNull().default("TITULAR"), // TITULAR | PROVISIONAL | SUPLENTE
  hasSubstitute: boolean("has_substitute").notNull().default(false),
  substituteStaffId: uuid("substitute_staff_id").references(() => staff.id),
  scheduleText: text("schedule_text"),
  cupof: text("cupof"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("staff_cargos_cat_idx").on(t.category)]);

/* ─────── FASES 21 Y 22: MESAS COMPLETA CARRERA Y SNAPSHOTS HISTÓRICOS ─────── */

export const completaCarreraRequests = pgTable("completa_carrera_requests", {
  id: id(),
  requestCode: text("request_code").notNull().unique(), // Ej: MCC-2026-0001
  studentId: uuid("student_id").notNull().references(() => students.id),
  dni: text("dni").notNull(),
  fullName: text("full_name").notNull(),
  email: text("email"),
  graduationYear: integer("graduation_year"),
  requestedSubjects: jsonb("requested_subjects").notNull().default(sql`'[]'::jsonb`),
  status: text("status").notNull().default("pendiente"), // pendiente | parcial | mesa_asignada
  source: text("source").notNull().default("autogestion"), // autogestion | manual_historico
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("mcc_req_stu_idx").on(t.studentId),
  index("mcc_req_dni_idx").on(t.dni),
]);

export const cycleHistoricalSnapshots = pgTable("cycle_historical_snapshots", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  year: integer("year").notNull().unique(),
  snapshotData: jsonb("snapshot_data").notNull(),
  counts: jsonb("counts").notNull().default(sql`'{}'::jsonb`),
  editHistory: jsonb("edit_history").notNull().default(sql`'[]'::jsonb`),
  createdBy: uuid("created_by"),
  createdByEmail: text("created_by_email"),
  updatedBy: uuid("updated_by"),
  updatedByEmail: text("updated_by_email"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ─────── FASE 23: AULA VIRTUAL (POR MATERIA Y AÑO / CURSO) ─────── */

export const virtualClassroomPosts = pgTable("virtual_classroom_posts", {
  id: id(),
  schoolYearId: uuid("school_year_id").notNull().references(() => schoolYears.id),
  sectionId: uuid("section_id").notNull().references(() => sections.id),
  courseSubjectId: uuid("course_subject_id").notNull().references(() => courseSubjects.id),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  targetType: text("target_type").notNull().default("curso"), // curso | individual | grupo
  targetStudentIds: jsonb("target_student_ids").notNull().default(sql`'[]'::jsonb`),
  driveUrl: text("drive_url"),
  pdfFilename: text("pdf_filename"),
  pdfMime: text("pdf_mime"),
  pdfSize: integer("pdf_size"),
  pdfStoragePath: text("pdf_storage_path"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("vc_posts_cs_idx").on(t.courseSubjectId),
  index("vc_posts_sec_idx").on(t.sectionId),
]);

export const virtualClassroomReads = pgTable("virtual_classroom_reads", {
  postId: uuid("post_id").notNull().references(() => virtualClassroomPosts.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.postId, t.userId] })]);

/* ─────── FASE 23.3: SOLICITUDES DE ACCESO PARA EXALUMNOS (COMPLETA CARRERA) ─────── */

export const alumniAccessRequests = pgTable("alumni_access_requests", {
  id: id(),
  dni: text("dni").notNull(),
  fullName: text("full_name").notNull(),
  graduationYear: integer("graduation_year").notNull(),
  email: text("email").notNull(),
  status: text("status").notNull().default("pendiente"), // pendiente | autorizado | rechazado
  rejectionReason: text("rejection_reason"),
  linkedStudentId: uuid("linked_student_id").references(() => students.id),
  reviewedBy: uuid("reviewed_by"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("alumni_req_dni_idx").on(t.dni)]);

/* ───────────────────────────── AUDITORÍA ───────────────────────────── */

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: uuid("user_id"),
  userEmail: text("user_email"),
  role: text("role"),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  sensitive: boolean("sensitive").notNull().default(false),
  ip: text("ip"),
  createdAt: createdAt(),
}, (t) => [index("audit_entity").on(t.entity, t.entityId), index("audit_user").on(t.userId)]);
