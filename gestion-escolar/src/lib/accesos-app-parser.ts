import ExcelJS from "exceljs";
import { splitName } from "./pofa-parser";

export interface ParsedAccesoRow {
  lastName: string;
  firstName: string;
  fullName: string;
  email: string | null;
  dni: string | null;
  cuil: string | null;
  birthDate: string | null;
  phone: string | null;
  role: "conduccion" | "docente" | "preceptor" | "eoe";
  position: string;
  revista: string | null;
  courseLabels: string[]; // Ej: ["1°B", "2°B"]
  subjectNames: string[]; // Ej: ["MATEMATICA", "HISTORIA"]
  notes: string | null;
}

function normHeader(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeIsoDate(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const dmY = t.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmY) {
    return `${dmY[3]}-${dmY[2].padStart(2, "0")}-${dmY[1].padStart(2, "0")}`;
  }
  return null;
}

function classifyRole(rawRole: string, rawPosition: string): {
  role: ParsedAccesoRow["role"];
  position: string;
} {
  const combined = normHeader(`${rawRole} ${rawPosition}`);
  if (
    combined.includes("conduccion") ||
    combined.includes("director") ||
    combined.includes("directora") ||
    combined.includes("vicedirector") ||
    combined.includes("secretari")
  ) {
    return { role: "conduccion", position: rawPosition.trim() || rawRole.trim() || "CONDUCCIÓN" };
  }
  if (combined.includes("preceptor")) {
    return { role: "preceptor", position: rawPosition.trim() || "PRECEPTOR" };
  }
  if (
    combined.includes("eoe") ||
    combined.includes("orientacion") ||
    combined.includes("psicopedag") ||
    combined.includes("asistente educacional") ||
    combined.includes("trabajador social")
  ) {
    return { role: "eoe", position: rawPosition.trim() || "EOE" };
  }
  return { role: "docente", position: rawPosition.trim() || "DOCENTE" };
}

function extractCourseLabels(raw: string): string[] {
  if (!raw.trim()) return [];
  const matches = raw
    .toUpperCase()
    .replace(/°|º/g, "")
    .matchAll(/\b([1-6])\s*([A-D12])\b/g);
  const out: string[] = [];
  for (const m of matches) {
    const yr = m[1];
    const div = m[2] === "1" ? "A" : m[2] === "2" ? "B" : m[2];
    const label = `${yr}°${div}`;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

function parseListItems(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[;,\/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseMatrix(rows: string[][]): { rows: ParsedAccesoRow[]; warnings: string[] } {
  let headerIdx = -1;
  let headers: string[] = [];

  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const normed = rows[i].map(normHeader);
    const hasName = normed.some((h) =>
      h.includes("apellido") || h.includes("docente") || h.includes("nombre") || h.includes("usuario"),
    );
    const hasMailOrDni = normed.some((h) =>
      h.includes("correo") || h.includes("email") || h.includes("mail") || h.includes("dni") || h.includes("cuit") || h.includes("cuil"),
    );
    if (hasName && hasMailOrDni) {
      headerIdx = i;
      headers = normed;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error(
      "No se reconocieron encabezados válidos en ACCESOS_APP_ESCUELA_45 (se esperan columnas como Apellido y Nombre, Correo @abc.gob.ar, DNI/CUIT, Clasificación/Rol, Cursos/Materias).",
    );
  }

  const findIdx = (patterns: string[]): number =>
    headers.findIndex((h) => patterns.some((p) => h === p || h.includes(p)));

  const idxFullName = headers.findIndex(
    (h) => (h.includes("apellido") && h.includes("nombre")) || h === "docente" || h === "nombre completo" || h === "usuario",
  );
  const idxLast = headers.findIndex((h) => h === "apellido" || h === "apellidos");
  const idxFirst = headers.findIndex((h) => h === "nombre" || h === "nombres");
  const idxEmail = findIdx(["correo abc", "email abc", "correo", "email", "mail"]);
  const idxDni = findIdx(["dni", "documento"]);
  const idxCuil = findIdx(["cuil", "cuit"]);
  const idxBirth = findIdx(["fecha de nacimiento", "nacimiento", "fecha nac"]);
  const idxPhone = findIdx(["celular", "telefono", "tel", "whatsapp"]);
  const idxRole = findIdx(["clasificacion", "perfil", "rol", "tipo de usuario", "funcion"]);
  const idxPos = findIdx(["cargo", "puesto"]);
  const idxRev = findIdx(["revista", "situacion"]);
  const idxCourses = findIdx(["curso", "seccion", "division"]);
  const idxSubjects = findIdx(["materia", "asignatura", "espacio"]);
  const idxNotes = findIdx(["observacion", "nota", "licencia"]);

  const parsed: ParsedAccesoRow[] = [];
  const warnings: string[] = [];
  let currentSectionCourses: string[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => !String(c ?? "").trim())) continue;

    // Detectar encabezados de sección en planilla multi-bloque (ej: "2. DOCENTES — CURSO 1° A (8 registros)")
    const col0 = String(r[0] ?? "").trim();
    const otherColsEmpty = r.slice(1).every((c) => !String(c ?? "").trim() || String(c ?? "").trim() === col0);
    if (otherColsEmpty && col0) {
      const detectedCourses = extractCourseLabels(col0);
      if (detectedCourses.length > 0) {
        currentSectionCourses = detectedCourses;
      } else if (/conducci|preceptor|eoe/i.test(col0)) {
        currentSectionCourses = [];
      }
      continue;
    }

    // Saltar encabezados repetidos entre bloques ("ROL | ESPACIO CURRICULAR | APELLIDO Y NOMBRE | CORREO ABC")
    const rNorm0 = normHeader(col0);
    const rNormName = idxFullName >= 0 ? normHeader(String(r[idxFullName] ?? "")) : "";
    if (
      (rNorm0 === "rol" || rNorm0 === "perfil" || rNorm0 === "clasificacion") &&
      (rNormName.includes("apellido") || rNormName.includes("nombre"))
    ) {
      continue;
    }

    let lastName = "";
    let firstName = "";
    let fullName = "";

    if (idxLast >= 0 && idxFirst >= 0 && idxLast !== idxFirst) {
      lastName = (r[idxLast] ?? "").trim().toUpperCase();
      firstName = (r[idxFirst] ?? "").trim();
      fullName = `${lastName}${firstName ? `, ${firstName}` : ""}`;
    } else if (idxFullName >= 0) {
      const sp = splitName(r[idxFullName] ?? "");
      lastName = sp.lastName.toUpperCase();
      firstName = sp.firstName;
      fullName = sp.fullName;
    } else if (idxLast >= 0) {
      const sp = splitName(r[idxLast] ?? "");
      lastName = sp.lastName.toUpperCase();
      firstName = sp.firstName;
      fullName = sp.fullName;
    }

    if (!lastName) continue;

    const rawEmail = idxEmail >= 0 ? (r[idxEmail] ?? "").trim().toLowerCase() : "";
    let email: string | null = rawEmail || null;
    if (email && !email.includes("@")) email = null;
    if (email && !email.endsWith("@abc.gob.ar")) {
      warnings.push(`Fila ${i + 1} (${fullName}): el correo "${email}" no pertenece a @abc.gob.ar y no se habilitará para acceso institucional.`);
      email = null;
    }

    const dniRaw = idxDni >= 0 ? (r[idxDni] ?? "").replace(/\D/g, "") : "";
    const cuilRaw = idxCuil >= 0 ? (r[idxCuil] ?? "").trim() : "";
    const birthDate = idxBirth >= 0 ? normalizeIsoDate(r[idxBirth] ?? "") : null;
    const phone = idxPhone >= 0 ? (r[idxPhone] ?? "").trim() || null : null;
    const rawRole = idxRole >= 0 ? (r[idxRole] ?? "").trim() : "";
    const rawPos = idxPos >= 0 ? (r[idxPos] ?? "").trim() : "";
    const { role, position } = classifyRole(rawRole, rawPos);
    const revista = idxRev >= 0 ? (r[idxRev] ?? "").trim().toUpperCase() || null : null;
    const rowCourses = idxCourses >= 0 ? extractCourseLabels(r[idxCourses] ?? "") : [];
    const courseLabels = rowCourses.length > 0 ? rowCourses : currentSectionCourses;
    const subjectNames = idxSubjects >= 0 ? parseListItems(r[idxSubjects] ?? "") : [];
    const notes = idxNotes >= 0 ? (r[idxNotes] ?? "").trim() || null : null;

    parsed.push({
      lastName,
      firstName,
      fullName,
      email,
      dni: dniRaw || null,
      cuil: cuilRaw || null,
      birthDate,
      phone,
      role,
      position,
      revista,
      courseLabels,
      subjectNames,
      notes,
    });
  }

  return { rows: parsed, warnings };
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val == null) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("result" in val && val.result != null) {
      return val.result instanceof Date ? val.result.toISOString().slice(0, 10) : String(val.result).trim();
    }
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("").trim();
    }
  }
  return String(val).trim();
}

export async function parseAccesosAppBuffer(
  buffer: Buffer,
  filenameOrMime = "",
): Promise<{ rows: ParsedAccesoRow[]; warnings: string[] }> {
  const isZipXlsx =
    (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) ||
    /\.xlsx$/i.test(filenameOrMime) ||
    filenameOrMime.includes("spreadsheetml");

  if (isZipXlsx) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    for (const ws of wb.worksheets) {
      const matrix: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals: string[] = [];
        const maxCol = Math.max(row.cellCount, 12);
        for (let c = 1; c <= maxCol; c++) {
          vals.push(cellToString(row.getCell(c).value));
        }
        matrix.push(vals);
      });
      try {
        const res = parseMatrix(matrix);
        if (res.rows.length > 0) return res;
      } catch {
        // continuar con siguiente hoja
      }
    }
    throw new Error("No se encontró una hoja válida en ACCESOS_APP_ESCUELA_45 (.xlsx).");
  }

  let text = buffer.toString("utf8");
  if (text.includes("\uFFFD")) text = buffer.toString("latin1");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const firstHeader = lines.slice(0, 10).find((l) => l.includes(";") || l.includes(",")) ?? "";
  const sep = firstHeader.split(";").length >= firstHeader.split(",").length ? ";" : ",";
  return parseMatrix(lines.map((l) => parseCsvLine(l, sep)));
}
