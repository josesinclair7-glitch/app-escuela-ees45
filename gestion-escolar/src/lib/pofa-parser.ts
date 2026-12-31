import ExcelJS from "exceljs";

export interface ParsedStaffRow {
  kind: "cargo" | "docente";
  position: string;
  lastName: string;
  firstName: string;
  fullName: string;
  cuil: string | null;
  dni: string | null;
  revista: string | null;
  cupof: string | null;
  yearLevel?: number;
  divisionLetter?: string;
  divisionNumber?: number;
  shift?: "MAÑANA" | "TARDE" | "VESPERTINO";
  orientation?: string;
  subjectName?: string;
  subjectCode?: string;
  modules?: number;
  schedule?: { dia: string; horario: string }[];
  notes?: string;
  rowNumber: number;
}

function cellToString(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object") {
    const obj = v as Record<string, unknown>;
    if ("result" in obj) return obj.result == null ? "" : String(obj.result);
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((t: { text?: string }) => t.text ?? "").join("");
    }
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return "";
  }
  return String(v).replace(/\s+/g, " ").trim();
}

export function splitName(raw: string): { lastName: string; firstName: string; fullName: string } {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return { lastName: "", firstName: "", fullName: "" };
  if (clean.includes(",")) {
    const [last, ...rest] = clean.split(",");
    return {
      lastName: last.trim(),
      firstName: rest.join(",").trim(),
      fullName: `${last.trim()}, ${rest.join(",").trim()}`.replace(/,\s*$/, ""),
    };
  }
  const parts = clean.split(" ");
  if (parts.length === 1) return { lastName: parts[0], firstName: "", fullName: parts[0] };
  return {
    lastName: parts.slice(0, -1).join(" "),
    firstName: parts[parts.length - 1],
    fullName: clean,
  };
}

export function parseDivision(raw: string): { letter: string; number: number } {
  const s = raw.trim().toUpperCase();
  if (s === "1" || s === "A") return { letter: "A", number: 1 };
  if (s === "2" || s === "B") return { letter: "B", number: 2 };
  if (s === "3" || s === "C") return { letter: "C", number: 3 };
  if (s === "4" || s === "D") return { letter: "D", number: 4 };
  const code = s.charCodeAt(0);
  if (code >= 65 && code <= 90) return { letter: s[0], number: code - 64 };
  const n = parseInt(s, 10);
  if (!Number.isNaN(n) && n >= 1) return { letter: String.fromCharCode(64 + n), number: n };
  return { letter: "A", number: 1 };
}

export function parseShift(raw: string): "MAÑANA" | "TARDE" | "VESPERTINO" {
  const s = raw.trim().toUpperCase();
  if (s === "M" || s.startsWith("MA")) return "MAÑANA";
  if (s === "T" || s.startsWith("TA")) return "TARDE";
  if (s === "V" || s.startsWith("VE")) return "VESPERTINO";
  return "MAÑANA";
}

function parseSubjectCode(raw: string): { name: string; code: string | null } {
  const clean = raw.replace(/\s+/g, " ").trim();
  const match = clean.match(/^(.*?)\s*-\s*([A-Z0-9]{2,5})\s*-\s*$/i);
  if (match) {
    return { name: match[1].trim(), code: match[2].toUpperCase() };
  }
  return { name: clean, code: null };
}

function formatCuil(p1: string, p2: string, p3: string): { cuil: string | null; dni: string | null } {
  const d = p2.replace(/\D/g, "");
  if (!d || d.length < 6) return { cuil: null, dni: null };
  const a = p1.replace(/\D/g, "");
  const c = p3.replace(/\D/g, "");
  const cuil = a && c ? `${a}-${d}-${c}` : d;
  return { cuil, dni: d };
}

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];

export async function parsePofaBuffer(buffer: Buffer, filename: string): Promise<{
  cargos: ParsedStaffRow[];
  docentes: ParsedStaffRow[];
  warnings: string[];
}> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv")) {
    return parsePofaCsv(buffer.toString("utf8"));
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("POFA") ?? wb.worksheets[0];
  if (!ws) throw new Error("El archivo Excel no contiene hojas legibles");

  const cargos: ParsedStaffRow[] = [];
  const docentes: ParsedStaffRow[] = [];
  const warnings: string[] = [];

  // Cuadro 1: filas 9..70 aprox (hasta "Total Docentes Cargo")
  for (let r = 8; r <= Math.min(75, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const cargo = cellToString(row.getCell(2).value);
    const nombre = cellToString(row.getCell(3).value);
    if (!cargo || !nombre || cargo === "CARGO" || cargo.startsWith("Total")) continue;
    const revista = cellToString(row.getCell(6).value) || null;
    const { cuil, dni } = formatCuil(
      cellToString(row.getCell(11).value),
      cellToString(row.getCell(12).value),
      cellToString(row.getCell(13).value),
    );
    const cupof = cellToString(row.getCell(14).value) || null;
    const { lastName, firstName, fullName } = splitName(nombre);
    cargos.push({
      kind: "cargo",
      position: cargo,
      lastName,
      firstName,
      fullName,
      cuil,
      dni,
      revista,
      cupof,
      rowNumber: r,
    });
  }

  // Cuadro 7: buscar encabezado "Espacio Curricular"
  let headerRow = 216;
  for (let r = 200; r <= Math.min(250, ws.rowCount); r++) {
    if (cellToString(ws.getRow(r).getCell(6).value).toLowerCase().includes("espacio curricular")) {
      headerRow = r;
      break;
    }
  }

  for (let r = headerRow + 1; r <= Math.min(1545, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const sede = cellToString(row.getCell(1).value);
    const anioRaw = cellToString(row.getCell(2).value);
    const secRaw = cellToString(row.getCell(3).value);
    const turnoRaw = cellToString(row.getCell(4).value);
    const orientRaw = cellToString(row.getCell(5).value);
    const materiaRaw = cellToString(row.getCell(6).value);
    const nombreRaw = cellToString(row.getCell(10).value);

    if (!anioRaw || !materiaRaw || anioRaw.toLowerCase().includes("total")) continue;
    const yearMatch = anioRaw.match(/(\d)/);
    if (!yearMatch) continue;
    const yearLevel = Number(yearMatch[1]);
    if (yearLevel < 1 || yearLevel > 6) continue;

    const { letter, number } = parseDivision(secRaw || "A");
    const shift = parseShift(turnoRaw || (yearLevel <= 2 ? "M" : "T"));
    const { name: subjectName, code: subjectCode } = parseSubjectCode(materiaRaw);

    const modT = Number(cellToString(row.getCell(7).value)) || 0;
    const modTI = Number(cellToString(row.getCell(8).value)) || 0;
    const modP = Number(cellToString(row.getCell(9).value)) || 0;
    const modules = modT + modTI + modP || undefined;

    const { cuil, dni } = formatCuil(
      cellToString(row.getCell(11).value),
      cellToString(row.getCell(12).value),
      cellToString(row.getCell(13).value),
    );
    const cupof = cellToString(row.getCell(15).value) || null;
    const revista = cellToString(row.getCell(17).value) || null;
    const notes = cellToString(row.getCell(27).value) || undefined;

    const schedule: { dia: string; horario: string }[] = [];
    for (let d = 0; d < 5; d++) {
      const h = cellToString(row.getCell(22 + d).value);
      if (h) schedule.push({ dia: DAYS[d], horario: h });
    }

    const { lastName, firstName, fullName } = splitName(nombreRaw || "SIN DESIGNAR");
    if (!cuil && fullName !== "SIN DESIGNAR") {
      warnings.push(`Fila ${r} (${fullName} — ${subjectName} ${yearLevel}°${letter}): sin CUIL registrado en POFA`);
    }

    docentes.push({
      kind: "docente",
      position: "DOCENTE",
      lastName,
      firstName,
      fullName,
      cuil,
      dni,
      revista,
      cupof,
      yearLevel,
      divisionLetter: letter,
      divisionNumber: number,
      shift,
      orientation: orientRaw || (yearLevel <= 3 ? "Ciclo Básico" : "Ciencias Sociales"),
      subjectName,
      subjectCode: subjectCode ?? undefined,
      modules,
      schedule,
      notes: notes ?? (sede ? undefined : undefined),
      rowNumber: r,
    });
  }

  return { cargos, docentes, warnings };
}

function parsePofaCsv(text: string): {
  cargos: ParsedStaffRow[];
  docentes: ParsedStaffRow[];
  warnings: string[];
} {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  const sep = lines[0]?.includes(";") ? ";" : ",";
  const docentes: ParsedStaffRow[] = [];
  const warnings: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.replace(/^"|"$/g, "").trim());
    if (cols.length < 5) continue;
    const [anioRaw, secRaw, turnoRaw, materiaRaw, nombreRaw, cuilRaw, revistaRaw, modRaw] = cols;
    const yearLevel = Number(anioRaw.replace(/\D/g, "")) || 1;
    const { letter, number } = parseDivision(secRaw || "A");
    const { lastName, firstName, fullName } = splitName(nombreRaw || "SIN DESIGNAR");
    const { name: subjectName, code: subjectCode } = parseSubjectCode(materiaRaw);
    const dni = (cuilRaw ?? "").replace(/\D/g, "").slice(2, 10) || null;
    docentes.push({
      kind: "docente",
      position: "DOCENTE",
      lastName,
      firstName,
      fullName,
      cuil: cuilRaw || null,
      dni,
      revista: revistaRaw || null,
      cupof: null,
      yearLevel,
      divisionLetter: letter,
      divisionNumber: number,
      shift: parseShift(turnoRaw || "M"),
      orientation: yearLevel <= 3 ? "Ciclo Básico" : "Ciencias Sociales",
      subjectName,
      subjectCode: subjectCode ?? undefined,
      modules: Number(modRaw) || undefined,
      schedule: [],
      rowNumber: i + 1,
    });
  }
  return { cargos: [], docentes, warnings };
}
