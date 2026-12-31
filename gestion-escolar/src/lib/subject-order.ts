/**
 * Fase 7 Módulo 6: Orden Oficial de Asignaturas por Año
 * Provincia de Buenos Aires — Educación Secundaria Orientada en Ciencias Sociales (E.E.S. N° 45).
 *
 * Las materias marcadas con `specific: true` pertenecen a la formación específica de la orientación.
 */

export interface OfficialSubjectSpec {
  order: number;
  name: string;
  specific?: boolean;
  aliases: string[];
}

export const OFFICIAL_CURRICULUM_BY_YEAR: Record<number, OfficialSubjectSpec[]> = {
  1: [
    { order: 1, name: "PRÁCTICAS DEL LENGUAJE", aliases: ["PRACTICAS DEL LENGUAJE", "PLG"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM"] },
    { order: 3, name: "CIENCIAS SOCIALES", aliases: ["CIENCIAS SOCIALES", "CSC"] },
    { order: 4, name: "CIENCIAS NATURALES", aliases: ["CIENCIAS NATURALES", "CNT"] },
    {
      order: 5,
      name: "EDUCACIÓN ARTÍSTICA",
      aliases: ["EDUCACION ARTISTICA", "ED ARTISTICA", "ARTISTICA", "MUSICA", "PLASTICA", "DANZA", "TEATRO", "AMC", "APV"],
    },
    { order: 6, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 7, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    {
      order: 8,
      name: "CONSTRUCCIÓN DE CIUDADANÍA",
      aliases: ["CONSTRUCCION DE CIUDADANIA", "CONSTRUCCION DE LA CIUDADANIA", "CCD"],
    },
  ],
  2: [
    { order: 1, name: "PRÁCTICAS DEL LENGUAJE", aliases: ["PRACTICAS DEL LENGUAJE", "PLG"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM"] },
    { order: 3, name: "HISTORIA", aliases: ["HISTORIA", "HTR"] },
    { order: 4, name: "GEOGRAFÍA", aliases: ["GEOGRAFIA", "GGF"] },
    { order: 5, name: "BIOLOGÍA", aliases: ["BIOLOGIA", "BLG"] },
    { order: 6, name: "FÍSICO-QUÍMICA", aliases: ["FISICO QUIMICA", "FISICOQUIMICA", "FQA"] },
    {
      order: 7,
      name: "EDUCACIÓN ARTÍSTICA",
      aliases: ["EDUCACION ARTISTICA", "ED ARTISTICA", "ARTISTICA", "MUSICA", "PLASTICA", "DANZA", "TEATRO", "AMC", "APV"],
    },
    { order: 8, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 9, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    {
      order: 10,
      name: "CONSTRUCCIÓN DE CIUDADANÍA",
      aliases: ["CONSTRUCCION DE CIUDADANIA", "CONSTRUCCION DE LA CIUDADANIA", "CCD"],
    },
  ],
  3: [
    { order: 1, name: "PRÁCTICAS DEL LENGUAJE", aliases: ["PRACTICAS DEL LENGUAJE", "PLG"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM"] },
    { order: 3, name: "HISTORIA", aliases: ["HISTORIA", "HTR"] },
    { order: 4, name: "GEOGRAFÍA", aliases: ["GEOGRAFIA", "GGF"] },
    { order: 5, name: "BIOLOGÍA", aliases: ["BIOLOGIA", "BLG"] },
    { order: 6, name: "FÍSICO-QUÍMICA", aliases: ["FISICO QUIMICA", "FISICOQUIMICA", "FQA"] },
    {
      order: 7,
      name: "EDUCACIÓN ARTÍSTICA",
      aliases: ["EDUCACION ARTISTICA", "ED ARTISTICA", "ARTISTICA", "MUSICA", "PLASTICA", "DANZA", "TEATRO", "AMC", "APV"],
    },
    { order: 8, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 9, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    {
      order: 10,
      name: "CONSTRUCCIÓN DE CIUDADANÍA",
      aliases: ["CONSTRUCCION DE CIUDADANIA", "CONSTRUCCION DE LA CIUDADANIA", "CCD"],
    },
  ],
  4: [
    { order: 1, name: "LITERATURA", aliases: ["LITERATURA", "LIT"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM", "MATEMATICA CICLO SUPERIOR"] },
    { order: 3, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    { order: 4, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 5, name: "SALUD Y ADOLESCENCIA", aliases: ["SALUD Y ADOLESCENCIA", "SYA"] },
    { order: 6, name: "INTRODUCCIÓN A LA FÍSICA", aliases: ["INTRODUCCION A LA FISICA", "IAF", "FISICA"] },
    { order: 7, name: "BIOLOGÍA", aliases: ["BIOLOGIA", "BLG"] },
    { order: 8, name: "HISTORIA", aliases: ["HISTORIA", "HTR"] },
    { order: 9, name: "GEOGRAFÍA", aliases: ["GEOGRAFIA", "GGF"] },
    { order: 10, name: "NTICX", aliases: ["NTICX", "NTI", "NUEVAS TECNOLOGIAS"] },
    { order: 11, name: "PSICOLOGÍA", specific: true, aliases: ["PSICOLOGIA", "PSC"] },
  ],
  5: [
    { order: 1, name: "LITERATURA", aliases: ["LITERATURA", "LIT"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM", "MATEMATICA CICLO SUPERIOR"] },
    { order: 3, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    { order: 4, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 5, name: "POLÍTICA Y CIUDADANÍA", aliases: ["POLITICA Y CIUDADANIA", "PYC"] },
    { order: 6, name: "INTRODUCCIÓN A LA QUÍMICA", aliases: ["INTRODUCCION A LA QUIMICA", "IAQ", "QUIMICA"] },
    { order: 7, name: "HISTORIA", aliases: ["HISTORIA", "HTR"] },
    { order: 8, name: "GEOGRAFÍA", aliases: ["GEOGRAFIA", "GGF"] },
    { order: 9, name: "SOCIOLOGÍA", specific: true, aliases: ["SOCIOLOGIA", "SOC"] },
    {
      order: 10,
      name: "COMUNICACIÓN, CULTURA Y SOCIEDAD",
      specific: true,
      aliases: ["COMUNICACION CULTURA Y SOCIEDAD", "COMUNICACION, CULTURA Y SOCIEDAD", "CCS"],
    },
    { order: 11, name: "ECONOMÍA POLÍTICA", specific: true, aliases: ["ECONOMIA POLITICA", "ECP"] },
  ],
  6: [
    { order: 1, name: "LITERATURA", aliases: ["LITERATURA", "LIT"] },
    { order: 2, name: "MATEMÁTICA", aliases: ["MATEMATICA", "MTM", "MATEMATICA CICLO SUPERIOR"] },
    { order: 3, name: "INGLÉS", aliases: ["INGLES", "IGS"] },
    { order: 4, name: "EDUCACIÓN FÍSICA", aliases: ["EDUCACION FISICA", "ED FISICA", "EFC"] },
    { order: 5, name: "TRABAJO Y CIUDADANÍA", aliases: ["TRABAJO Y CIUDADANIA", "TYC"] },
    { order: 6, name: "FILOSOFÍA", aliases: ["FILOSOFIA", "FLF", "FIL"] },
    { order: 7, name: "ARTE", aliases: ["ARTE", "ART"] },
    { order: 8, name: "HISTORIA", specific: true, aliases: ["HISTORIA", "HTR"] },
    { order: 9, name: "GEOGRAFÍA", specific: true, aliases: ["GEOGRAFIA", "GGF"] },
    {
      order: 10,
      name: "PROY. INVEST. EN CIENCIAS SOCIALES",
      specific: true,
      aliases: [
        "PROY INVEST EN CIENCIAS SOCIALES",
        "PROYECTO DE INVESTIGACION EN CIENCIAS SOCIALES",
        "PIC",
      ],
    },
  ],
};

export function normalizeSubjectKey(raw: string): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function getOfficialSubjectOrder(
  subjectName: string,
  yearLevel?: number | null,
  subjectCode?: string | null,
): number {
  const normName = normalizeSubjectKey(subjectName);
  const normCode = normalizeSubjectKey(subjectCode ?? "");
  const yr = yearLevel && OFFICIAL_CURRICULUM_BY_YEAR[yearLevel] ? yearLevel : null;

  const searchYears = yr ? [yr] : [1, 2, 3, 4, 5, 6];
  for (const y of searchYears) {
    const specs = OFFICIAL_CURRICULUM_BY_YEAR[y] ?? [];
    for (const spec of specs) {
      if (normCode && spec.aliases.includes(normCode)) return spec.order;
      for (const alias of spec.aliases) {
        if (normName === alias || normName.includes(alias) || alias.includes(normName)) {
          return spec.order;
        }
      }
    }
  }
  return 999;
}

export function sortByOfficialSubjectOrder<T>(
  items: T[],
  getName: (item: T) => string,
  getYear?: (item: T) => number | null | undefined,
  getCode?: (item: T) => string | null | undefined,
): T[] {
  return [...items].sort((a, b) => {
    const ya = getYear ? (getYear(a) ?? 99) : 0;
    const yb = getYear ? (getYear(b) ?? 99) : 0;
    if (ya !== yb) return ya - yb;
    const oa = getOfficialSubjectOrder(getName(a), getYear ? getYear(a) : null, getCode ? getCode(a) : null);
    const ob = getOfficialSubjectOrder(getName(b), getYear ? getYear(b) : null, getCode ? getCode(b) : null);
    if (oa !== ob) return oa - ob;
    return getName(a).localeCompare(getName(b), "es");
  });
}

export function getOfficialSubjectsForYear(yearLevel: number): OfficialSubjectSpec[] {
  return OFFICIAL_CURRICULUM_BY_YEAR[yearLevel] ?? [];
}
