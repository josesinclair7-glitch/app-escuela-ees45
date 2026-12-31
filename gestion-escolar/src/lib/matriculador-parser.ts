import ExcelJS from "exceljs";
import { parseDivision, parseShift, splitName } from "./pofa-parser";

export interface ParsedGuardian {
  lastName: string;
  firstName: string;
  relationship: string;
  phone: string | null;
  dni: string | null;
  isPrimary: boolean;
}

export interface ParsedStudentRow {
  lastName: string;
  firstName: string;
  yearLevel: number;
  divisionLetter: string;
  divisionNumber: number;
  shift: "MAÑANA" | "TARDE" | "VESPERTINO";
  dni: string;
  sex: string | null;
  birthDate: string | null;
  nationality: string | null;
  address: string | null;
  locality: string | null;
  phone: string | null;
  mobile: string | null;
  condition: string | null;
  guardians: ParsedGuardian[];
}

function fixEncodingArtifacts(s: string): string {
  return s
    .replace(/MA¥ANA/gi, "MAÑANA")
    .replace(/\?/g, "Í")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isPlaceholder(s: string): boolean {
  const u = s.trim().toUpperCase();
  return !u || u === "-" || u === "SD" || u === "SD, SD" || u.startsWith("SIN INFO") || u.startsWith("SIN DATOS");
}

function normalizeIsoDate(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const dmY = t.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmY) {
    const dd = dmY[1].padStart(2, "0");
    const mm = dmY[2].padStart(2, "0");
    return `${dmY[3]}-${mm}-${dd}`;
  }
  return null;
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

function parseRowsMatrix(rows: string[][]): {
  students: ParsedStudentRow[];
  duplicates: string[];
  exportDate: string | null;
} {
  let exportDate: string | null = null;
  let headerIdx = -1;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const joined = row.join(" ");
    const dm = joined.match(/(\d{2}-\d{2}-\d{4})/);
    if (dm && !exportDate) exportDate = dm[1];

    const firstCol = (row[0] ?? "").trim().replace(/^"|"$/g, "").toLowerCase();
    if (firstCol === "estudiante" || firstCol === "alumno" || firstCol === "apellido y nombre") {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error("No se encontró el encabezado 'Estudiante' en el archivo Matriculador");
  }

  const seenDni = new Set<string>();
  const duplicates: string[] = [];
  const students: ParsedStudentRow[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cols = rows[i];
    if (!cols || cols.length < 5) continue;
    const joined = cols.join(" ");
    if (
      joined.includes("Esta información se encuentra protegida") ||
      joined.includes("Su uso es exclusivo") ||
      joined.includes("Se prohíbe su divulgación")
    ) {
      continue;
    }

    const fullName = fixEncodingArtifacts(cols[0] ?? "");
    const anioRaw = cols[1] ?? "";
    const secRaw = cols[2] ?? "1";
    const turnoRaw = fixEncodingArtifacts(cols[3] ?? "MAÑANA");
    const dni = (cols[4] ?? "").replace(/\D/g, "");
    if (!fullName || !dni) continue;

    if (seenDni.has(dni)) {
      duplicates.push(`${fullName} (DNI ${dni})`);
      continue;
    }
    seenDni.add(dni);

    const { lastName, firstName } = splitName(fullName);
    const yearLevel = Number(anioRaw.replace(/\D/g, "")) || 1;
    const { letter, number } = parseDivision(secRaw);
    const shift = parseShift(turnoRaw);

    const sex = cols[5]?.trim() || null;
    const birthDate = normalizeIsoDate(cols[6] ?? "");
    const nationality = cols[8]?.trim() || null;
    const addressRaw = fixEncodingArtifacts(cols[9] ?? "");
    const addrParts = addressRaw.split(",").map((p) => p.trim()).filter(Boolean);
    const locality = addrParts.length >= 2 ? addrParts.slice(-2).join(", ") : null;

    const phone = cols[10] && cols[10] !== "0" && cols[10] !== "-" ? cols[10].trim() : null;
    const mobile = cols[11] && cols[11] !== "0" && cols[11] !== "-" ? cols[11].trim() : null;

    const guardians: ParsedGuardian[] = [];
    const r1Name = fixEncodingArtifacts(cols[12] ?? "");
    if (!isPlaceholder(r1Name)) {
      const sp = splitName(r1Name);
      guardians.push({
        lastName: sp.lastName,
        firstName: sp.firstName,
        relationship: cols[13]?.trim() || "Responsable",
        phone: cols[14] && cols[14] !== "-" ? cols[14].trim() : null,
        dni: (cols[15] ?? "").replace(/\D/g, "") || null,
        isPrimary: true,
      });
    }
    const r2Name = fixEncodingArtifacts(cols[16] ?? "");
    if (!isPlaceholder(r2Name)) {
      const sp = splitName(r2Name);
      guardians.push({
        lastName: sp.lastName,
        firstName: sp.firstName,
        relationship: cols[17]?.trim() || "Responsable",
        phone: cols[18] && cols[18] !== "-" ? cols[18].trim() : null,
        dni: (cols[19] ?? "").replace(/\D/g, "") || null,
        isPrimary: guardians.length === 0,
      });
    }

    const condition = cols[20]?.trim() || null;

    students.push({
      lastName,
      firstName,
      yearLevel,
      divisionLetter: letter,
      divisionNumber: number,
      shift,
      dni,
      sex,
      birthDate,
      nationality,
      address: addressRaw || null,
      locality,
      phone,
      mobile,
      condition,
      guardians,
    });
  }

  return { students, duplicates, exportDate };
}

export function parseMatriculadorCsv(content: string): {
  students: ParsedStudentRow[];
  duplicates: string[];
  exportDate: string | null;
} {
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  let sep = ";";
  for (const l of lines) {
    const clean = l.trim();
    if (/^"?estudiante"?\s*;/i.test(clean)) {
      sep = ";";
      break;
    }
    if (/^"?estudiante"?\s*,/i.test(clean)) {
      sep = ",";
      break;
    }
  }

  const matrix = lines
    .map((l) => l.trim())
    .filter((l) => l && l !== '""')
    .map((l) => parseCsvLine(l, sep));

  return parseRowsMatrix(matrix);
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val == null) return "";
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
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

export async function parseMatriculadorBuffer(
  buffer: Buffer,
  filenameOrMime = "",
): Promise<{
  students: ParsedStudentRow[];
  duplicates: string[];
  exportDate: string | null;
}> {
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
        const maxCol = Math.max(row.cellCount, 21);
        for (let c = 1; c <= maxCol; c++) {
          vals.push(cellToString(row.getCell(c).value));
        }
        matrix.push(vals);
      });
      try {
        const res = parseRowsMatrix(matrix);
        if (res.students.length > 0) return res;
      } catch {
        // continuar con la siguiente hoja si hubiera varias
      }
    }
    throw new Error("No se encontró una hoja válida con encabezado 'Estudiante' en la planilla Excel (.xlsx)");
  }

  let text = buffer.toString("utf8");
  if (text.includes("\uFFFD")) {
    text = buffer.toString("latin1");
  }
  return parseMatriculadorCsv(text);
}
