import ExcelJS from "exceljs";

export interface ScheduleSlot {
  dia: "Lunes" | "Martes" | "Miércoles" | "Jueves" | "Viernes";
  horario: string;
  turno: "MAÑANA" | "TARDE";
  modulo?: string;
}

export interface ParsedCourseScheduleEntry {
  yearLevel: number;
  divisionLetter: string;
  rawSubject: string;
  normalizedKey: string;
  teacherHint: string;
  slots: ScheduleSlot[];
}

const DAY_COLS: { col: number; timeCol: number; dia: ScheduleSlot["dia"] }[] = [
  { col: 4, timeCol: 5, dia: "Lunes" },
  { col: 6, timeCol: 7, dia: "Martes" },
  { col: 8, timeCol: 9, dia: "Miércoles" },
  { col: 10, timeCol: 11, dia: "Jueves" },
  { col: 12, timeCol: 13, dia: "Viernes" },
];

const MORNING_TIMES: Record<string, string> = {
  "1°": "07:30 a 08:35",
  "2°": "08:40 a 09:30",
  "3°": "09:50 a 10:50",
  "4°": "11:00 a 12:00",
};

const AFTERNOON_3A_TIMES: Record<string, string> = {
  "1°": "12:30 a 13:30",
  "2°": "13:30 a 14:30",
  "3°": "14:50 a 15:50",
  "4°": "16:00 a 17:00",
};

const AFTERNOON_UPPER_TIMES: Record<string, string> = {
  "1°": "12:30 a 13:30",
  "2°": "13:30 a 14:30",
  "3°": "14:40 a 15:40",
  "4°": "15:50 a 16:50",
  "5°": "16:50 a 17:50",
};

function cellStr(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return o.result == null ? "" : String(o.result).trim();
    if ("richText" in o && Array.isArray(o.richText)) {
      return o.richText.map((t: { text?: string }) => t.text ?? "").join("").trim();
    }
    return "";
  }
  return String(v).replace(/\s+/g, " ").trim();
}

/** Normaliza nombres abreviados de HORARIOS EES45.xlsx para machear con POFA. */
export function matchSubjectKey(raw: string): string {
  const u = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (u.includes("PRACT") || u.includes("LENG")) return "PRACTICAS DEL LENGUAJE";
  if (u.includes("MATEMATICA")) return "MATEMATICA";
  if (u.includes("NATURALES")) return "CIENCIAS NATURALES";
  if (u === "C S SOCIALES" || u.includes("CIENCIAS SOCIALES")) return "CIENCIAS SOCIALES";
  if (u.includes("INGLES")) return "INGLES";
  if (u.includes("MUSICA") || u.includes("ARTISTICA")) return "ARTISTICA MUSICA";
  if (u.includes("FISICA") && (u.startsWith("E ") || u.startsWith("ED") || u.includes("EDUCACION"))) return "EDUCACION FISICA";
  if (u.includes("INT") && u.includes("FISICA")) return "INTRODUCCION A LA FISICA";
  if (u.includes("FISICO") && u.includes("QUIMICA")) return "FISICOQUIMICA";
  if (u.includes("INT") && u.includes("QUIMICA")) return "INTRODUCCION A LA QUIMICA";
  if (u === "CCD" || u.startsWith("CCD ") || u.includes("CONSTRUCCION")) return "CONSTRUCCION DE LA CIUDADANIA";
  if (u.includes("TRABAJO Y CIUD")) return "TRABAJO Y CIUDADANIA";
  if (u.includes("POLITICA Y CIUD")) return "POLITICA Y CIUDADANIA";
  if (u.includes("BIOLOGIA")) return "BIOLOGIA";
  if (u.includes("HISTORIA")) return "HISTORIA";
  if (u.includes("GEOGRAFIA")) return "GEOGRAFIA";
  if (u.includes("LITERATURA")) return "LITERATURA";
  if (u === "SADO" || u.includes("SALUD")) return "SALUD Y ADOLESCENCIA";
  if (u.includes("NTICX")) return "NTICX";
  if (u.includes("PSICOLOGIA")) return "PSICOLOGIA";
  if (u.includes("ECO") && u.includes("POLITICA")) return "ECONOMIA POLITICA";
  if (u.includes("COM") && u.includes("CULT")) return "COMUN CULTURA Y SOCIEDAD";
  if (u.includes("SOCIOLOGIA")) return "SOCIOLOGIA";
  if (u === "PICS" || u.includes("PROY") || u.includes("INVEST")) return "PROY INVEST";
  if (u.includes("FILOSOFIA")) return "FILOSOFIA";
  if (u === "ARTE") return "ARTE";
  return u;
}

function cleanContraCell(rawSubj: string, rawTime: string): { subj: string; horario: string }[] {
  const s = rawSubj.trim();
  if (!s) return [];
  // Caso especial 1B Miércoles: "CCD 12 A 13 DI CARLO" / "E. FISICA 16 A 16 TODDARO"
  const m = s.match(/^(CCD|E\.\s*FISICA)\s+(\d+\s*A\s*\d+)/i);
  if (m) {
    return [{ subj: m[1], horario: m[2].replace(/\s+/g, " ").toLowerCase().replace(" a ", ":00 a ") + ":00" }];
  }
  const t = rawTime ? rawTime.replace(/(\d{1,2})\s*A\s*(\d{1,2})/i, "$1:00 a $2:00").replace(/930\s*A\s*1130/i, "09:30 a 11:30") : "Contraturno";
  return [{ subj: s, horario: t }];
}

export async function parseHorariosXlsx(filePath: string): Promise<ParsedCourseScheduleEntry[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.getWorksheet("HORARIOS 2026") ?? wb.worksheets[0];
  if (!ws) throw new Error("No se encontró la hoja HORARIOS 2026");

  const byCourseSubject = new Map<string, ParsedCourseScheduleEntry>();

  let curYear = 0;
  let curDiv = "";

  function addSlot(yearLevel: number, div: string, rawSubj: string, teacher: string, slot: ScheduleSlot) {
    const norm = matchSubjectKey(rawSubj);
    if (!norm || norm.startsWith("RECREO")) return;
    const key = `${yearLevel}-${div}|${norm}`;
    const existing = byCourseSubject.get(key);
    if (!existing) {
      byCourseSubject.set(key, {
        yearLevel,
        divisionLetter: div,
        rawSubject: rawSubj,
        normalizedKey: norm,
        teacherHint: teacher,
        slots: [slot],
      });
    } else {
      if (!existing.teacherHint && teacher) existing.teacherHint = teacher;
      existing.slots.push(slot);
    }
  }

  for (let r = 1; r <= Math.min(200, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const c2 = cellStr(row.getCell(2).value);
    const c4 = cellStr(row.getCell(4).value);

    // Detectar inicio de bloque de curso: ej "1A" con "LUNES" en col 4
    if (/^[1-6][AB]$/i.test(c2) && c4.toUpperCase().includes("LUNES")) {
      curYear = Number(c2[0]);
      curDiv = c2[1].toUpperCase();
      continue;
    }

    if (!curYear || !curDiv) continue;
    if (!c2 || c2.toUpperCase().startsWith("RECREO")) continue;

    // Fila de módulo regular: 1°, 2°, 3°, 4°, 5° (la fila r tiene materia y r+1 tiene docente)
    if (/^[1-5]°$/.test(c2)) {
      const nextRow = ws.getRow(r + 1);
      const nextC2 = cellStr(nextRow.getCell(2).value);
      const timeMap =
        curYear <= 2 ? MORNING_TIMES : curYear === 3 ? AFTERNOON_3A_TIMES : AFTERNOON_UPPER_TIMES;
      const turno: "MAÑANA" | "TARDE" = curYear <= 2 ? "MAÑANA" : "TARDE";
      const horario = timeMap[c2] ?? c2;

      for (const dc of DAY_COLS) {
        const subj = cellStr(row.getCell(dc.col).value);
        if (!subj || subj.toUpperCase().startsWith("RECREO")) continue;
        const teacher = nextC2 === c2 ? cellStr(nextRow.getCell(dc.col).value) : "";
        addSlot(curYear, curDiv, subj, teacher, {
          dia: dc.dia,
          horario,
          turno,
          modulo: c2,
        });
      }
      if (nextC2 === c2) r++; // saltar fila de docentes ya leída
      continue;
    }

    // Fila de contraturno: TT (para cursos TM) o TM (para cursos TT)
    if (c2 === "TT" || c2 === "TM") {
      const nextRow = ws.getRow(r + 1);
      const nextC2 = cellStr(nextRow.getCell(2).value);
      const contraTurno: "MAÑANA" | "TARDE" = c2 === "TM" ? "MAÑANA" : "TARDE";

      for (const dc of DAY_COLS) {
        const rawSubj = cellStr(row.getCell(dc.col).value);
        const rawTime = cellStr(row.getCell(dc.timeCol).value);
        for (const item of cleanContraCell(rawSubj, rawTime)) {
          const teacher = nextC2 === c2 ? cellStr(nextRow.getCell(dc.col).value) : "";
          addSlot(curYear, curDiv, item.subj, teacher, {
            dia: dc.dia,
            horario: item.horario,
            turno: contraTurno,
            modulo: "Contraturno",
          });
        }
        // Revisar si en la fila siguiente había otra materia en contraturno (caso 1B Miércoles)
        if (nextC2 === c2) {
          const secondCell = cellStr(nextRow.getCell(dc.col).value);
          if (/^(CCD|E\.\s*FISICA)\s+\d+/i.test(secondCell)) {
            for (const item2 of cleanContraCell(secondCell, "")) {
              addSlot(curYear, curDiv, item2.subj, "", {
                dia: dc.dia,
                horario: item2.horario,
                turno: contraTurno,
                modulo: "Contraturno",
              });
            }
          }
        }
      }
      if (nextC2 === c2) r++;
    }
  }

  // Compactar bloques consecutivos del mismo día en un rango legible (ej. 1° y 2° módulo -> 07:30 a 09:30)
  for (const entry of byCourseSubject.values()) {
    const grouped = new Map<string, ScheduleSlot[]>();
    for (const sl of entry.slots) {
      const k = `${sl.dia}|${sl.turno}`;
      const arr = grouped.get(k) ?? [];
      arr.push(sl);
      grouped.set(k, arr);
    }
    const merged: ScheduleSlot[] = [];
    for (const arr of grouped.values()) {
      if (arr.length === 1) {
        merged.push(arr[0]);
      } else {
        const starts = arr.map((a) => a.horario.split(" a ")[0]?.trim()).filter(Boolean);
        const ends = arr.map((a) => a.horario.split(" a ")[1]?.trim()).filter(Boolean);
        const combinedHorario =
          starts.length && ends.length ? `${starts[0]} a ${ends[ends.length - 1]}` : arr.map((a) => a.horario).join(" / ");
        merged.push({
          dia: arr[0].dia,
          turno: arr[0].turno,
          horario: combinedHorario,
          modulo: arr.map((a) => a.modulo).filter(Boolean).join("+"),
        });
      }
    }
    entry.slots = merged;
  }

  return [...byCourseSubject.values()];
}
