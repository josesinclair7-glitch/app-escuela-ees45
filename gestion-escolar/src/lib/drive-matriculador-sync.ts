import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { parseMatriculadorBuffer } from "./matriculador-parser";
import { generateLegajo, inferLegajoYear } from "./legajo";
import { recordAudit } from "./audit";
import { getCachedConduccionDriveToken } from "./auth";

export const DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID = "1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg";
export const DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL =
  "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg";

const SETTINGS_KEY = "matriculador_drive_config";

export interface MatriculadorSyncStats {
  totalProcessed: number;
  inserted: number;
  updated: number;
  sectionChanges: number;
  duplicatesSkipped: number;
  exportDate: string | null;
}

export interface MatriculadorDriveConfig {
  folderUrl: string;
  folderId: string;
  directFileUrl: string;
  autoSyncEnabled: boolean;
  lastSyncAt: string | null;
  lastFileName: string | null;
  lastFileId: string | null;
  lastFileModifiedTime: string | null;
  lastSourceChannel: string | null;
  lastStats: MatriculadorSyncStats | null;
  lastError: string | null;
}

export function extractDriveIdFromUrl(input: string): {
  id: string;
  kind: "folder" | "spreadsheet" | "file";
} {
  const clean = input.trim();
  const folderMatch = clean.match(/\/folders\/([a-zA-Z0-9_-]{15,})/);
  if (folderMatch) return { id: folderMatch[1], kind: "folder" };

  const sheetMatch = clean.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,})/);
  if (sheetMatch) return { id: sheetMatch[1], kind: "spreadsheet" };

  const fileMatch = clean.match(/\/file\/d\/([a-zA-Z0-9_-]{15,})/);
  if (fileMatch) return { id: fileMatch[1], kind: "file" };

  const idQuery = clean.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (idQuery) return { id: idQuery[1], kind: "file" };

  return {
    id: /^[a-zA-Z0-9_-]{15,}$/.test(clean) ? clean : DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID,
    kind: "folder",
  };
}

export function getServiceAccountEmailForSharing(): string | null {
  return process.env.GOOGLE_DRIVE_CLIENT_EMAIL || process.env.FIREBASE_CLIENT_EMAIL || null;
}

async function mintServiceAccountDriveToken(): Promise<string | null> {
  const clientEmail = process.env.GOOGLE_DRIVE_CLIENT_EMAIL || process.env.FIREBASE_CLIENT_EMAIL;
  const rawKey = process.env.GOOGLE_DRIVE_PRIVATE_KEY || process.env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !rawKey) return null;

  try {
    const privateKey = rawKey.replace(/\\n/g, "\n");
    const now = Math.floor(Date.now() / 1000);
    const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(privateKey, "base64url")}`;

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${assertion}`,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

export async function getMatriculadorDriveConfig(): Promise<MatriculadorDriveConfig> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, SETTINGS_KEY)).limit(1);
  const raw = row && typeof row.value === "object" && row.value !== null ? (row.value as Record<string, any>) : {};

  const folderUrl =
    typeof raw.folderUrl === "string" && raw.folderUrl.trim()
      ? raw.folderUrl.trim()
      : DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL;
  const parsedFolder = extractDriveIdFromUrl(folderUrl);

  return {
    folderUrl,
    folderId: parsedFolder.id || DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID,
    directFileUrl: typeof raw.directFileUrl === "string" ? raw.directFileUrl.trim() : "",
    autoSyncEnabled: raw.autoSyncEnabled !== false,
    lastSyncAt: typeof raw.lastSyncAt === "string" ? raw.lastSyncAt : null,
    lastFileName: typeof raw.lastFileName === "string" ? raw.lastFileName : null,
    lastFileId: typeof raw.lastFileId === "string" ? raw.lastFileId : null,
    lastFileModifiedTime: typeof raw.lastFileModifiedTime === "string" ? raw.lastFileModifiedTime : null,
    lastSourceChannel: typeof raw.lastSourceChannel === "string" ? raw.lastSourceChannel : null,
    lastStats: raw.lastStats ?? null,
    lastError: typeof raw.lastError === "string" ? raw.lastError : null,
  };
}

export async function saveMatriculadorDriveConfig(
  partial: Partial<MatriculadorDriveConfig>,
  userId?: string,
): Promise<MatriculadorDriveConfig> {
  const db = await getDb();
  const current = await getMatriculadorDriveConfig();
  const nextFolderUrl = partial.folderUrl?.trim() || current.folderUrl || DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL;
  const parsed = extractDriveIdFromUrl(nextFolderUrl);

  const next: MatriculadorDriveConfig = {
    ...current,
    ...partial,
    folderUrl: nextFolderUrl,
    folderId: parsed.id || DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID,
  };

  await db
    .insert(schema.settings)
    .values({ key: SETTINGS_KEY, value: next, updatedBy: userId })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { value: next, updatedBy: userId, updatedAt: new Date() },
    });

  return next;
}

interface DriveFetchedFile {
  buffer: Buffer;
  filename: string;
  fileId: string;
  modifiedTime?: string;
  sourceChannel: string;
}

async function downloadDriveFileById(
  fileId: string,
  kindHint: "spreadsheet" | "file",
  filenameHint: string,
  bearerToken: string | null,
  apiKey: string | null,
): Promise<Buffer | null> {
  const headers: Record<string, string> = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {};

  // 1. Si tenemos token o API key de Drive v3
  if (bearerToken || apiKey) {
    const keyQs = !bearerToken && apiKey ? `&key=${encodeURIComponent(apiKey)}` : "";
    if (kindHint === "spreadsheet") {
      const expRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=${encodeURIComponent(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )}${keyQs}`,
        { headers },
      );
      if (expRes.ok) return Buffer.from(await expRes.arrayBuffer());
    }
    const mediaUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media${
      !bearerToken && apiKey ? `&key=${encodeURIComponent(apiKey)}` : ""
    }`;
    const mediaRes = await fetch(mediaUrl, { headers });
    if (mediaRes.ok) return Buffer.from(await mediaRes.arrayBuffer());
  }

  // 2. Descarga directa por URL pública/compartida (Google Sheets export o Drive uc?export=download)
  const urlsToTry =
    kindHint === "spreadsheet"
      ? [
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`,
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=csv`,
          `https://drive.google.com/uc?export=download&id=${fileId}`,
        ]
      : [
          `https://drive.google.com/uc?export=download&id=${fileId}`,
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`,
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=csv`,
        ];

  for (const u of urlsToTry) {
    try {
      const r = await fetch(u, { headers, redirect: "follow" });
      if (!r.ok) continue;
      const ct = (r.headers.get("content-type") ?? "").toLowerCase();
      // Evitar páginas HTML de inicio de sesión de Google
      if (ct.includes("text/html")) continue;
      const arr = await r.arrayBuffer();
      if (arr.byteLength > 64) {
        return Buffer.from(arr);
      }
    } catch {
      // continuar con la siguiente URL
    }
  }

  void filenameHint;
  return null;
}

function scoreCandidateFile(f: { name: string; mimeType?: string }): number {
  const n = f.name.toLowerCase();
  const m = (f.mimeType ?? "").toLowerCase();
  if (m === "application/vnd.google-apps.folder") return -1;
  // Fase 5: Mantener estrictamente separado el Matriculador de estudiantes del archivo ACCESOS_APP_ESCUELA_45 (legajos docentes)
  if (n.includes("accesos_app") || n.includes("accesos app") || n.includes("pofa") || n.includes("docente")) {
    return -1;
  }
  let score = 0;
  if (n.includes("matriculador") || n.includes("matricula") || n.includes("estudiantes")) score += 50;
  if (
    m === "application/vnd.google-apps.spreadsheet" ||
    m.includes("spreadsheetml") ||
    m.includes("csv") ||
    /\.(xlsx|csv|txt)$/i.test(n)
  ) {
    score += 30;
  }
  return score;
}

export async function fetchLatestMatriculadorFromGoogleDrive(
  cfg: MatriculadorDriveConfig,
): Promise<DriveFetchedFile> {
  const diagnostics: string[] = [];
  const oauthToken = getCachedConduccionDriveToken();
  const saToken = await mintServiceAccountDriveToken();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY || null;

  // A. Si Conducción configuró un enlace directo al archivo / Google Sheet del Matriculador
  if (cfg.directFileUrl) {
    const parsedDirect = extractDriveIdFromUrl(cfg.directFileUrl);
    if (parsedDirect.kind !== "folder") {
      const buf = await downloadDriveFileById(
        parsedDirect.id,
        parsedDirect.kind,
        "Matriculador_Drive",
        oauthToken || saToken,
        apiKey,
      );
      if (buf) {
        const ext = buf[0] === 0x50 && buf[1] === 0x4b ? ".xlsx" : ".csv";
        return {
          buffer: buf,
          filename: `Matriculador_Drive_${parsedDirect.id.slice(0, 8)}${ext}`,
          fileId: parsedDirect.id,
          sourceChannel: "Enlace directo Google Drive / Sheets",
        };
      }
      diagnostics.push("El enlace directo al archivo requiere permisos de lectura ('Cualquier persona con el enlace').");
    }
  }

  // B. Consultar la carpeta de Google Drive (1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg) vía API v3
  const authAttempts: { label: string; token: string | null; key: string | null }[] = [];
  if (oauthToken) authAttempts.push({ label: "Google OAuth Conducción", token: oauthToken, key: null });
  if (saToken) authAttempts.push({ label: "Cuenta de Servicio Institucional", token: saToken, key: null });
  if (apiKey) authAttempts.push({ label: "Google Drive API Key", token: null, key: apiKey });

  for (const att of authAttempts) {
    try {
      const q = encodeURIComponent(`'${cfg.folderId}' in parents and trashed = false`);
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime)&includeItemsFromAllDrives=true&supportsAllDrives=true${
        att.key ? `&key=${encodeURIComponent(att.key)}` : ""
      }`;
      const res = await fetch(url, {
        headers: att.token ? { Authorization: `Bearer ${att.token}` } : {},
      });

      if (!res.ok) {
        const txt = await res.text();
        if (txt.includes("SERVICE_DISABLED") || txt.includes("accessNotConfigured")) {
          diagnostics.push("API Google Drive pendiente de habilitar en Google Cloud (o carpeta privada).");
        } else {
          diagnostics.push(`${att.label}: HTTP ${res.status}`);
        }
        continue;
      }

      const payload = (await res.json()) as {
        files?: { id: string; name: string; mimeType: string; modifiedTime?: string }[];
      };
      const candidates = (payload.files ?? [])
        .map((f) => ({ ...f, _score: scoreCandidateFile(f) }))
        .filter((f) => f._score >= 0)
        .sort((a, b) => b._score - a._score);

      if (candidates.length === 0) {
        diagnostics.push(
          `${att.label}: la carpeta aún no fue compartida con ${getServiceAccountEmailForSharing() ?? "la cuenta de servicio"} o no contiene archivos visibles.`,
        );
        continue;
      }

      const chosen = candidates[0];
      const kind = chosen.mimeType === "application/vnd.google-apps.spreadsheet" ? "spreadsheet" : "file";
      const buf = await downloadDriveFileById(chosen.id, kind, chosen.name, att.token, att.key);
      if (buf) {
        return {
          buffer: buf,
          filename: chosen.name,
          fileId: chosen.id,
          modifiedTime: chosen.modifiedTime,
          sourceChannel: `Carpeta Google Drive (${att.label})`,
        };
      }
    } catch (e) {
      diagnostics.push(`${att.label}: ${e instanceof Error ? e.message : "error de red"}`);
    }
  }

  // C. Consultar vista pública embebida de la carpeta si tiene "Cualquier persona con el enlace: Lector"
  try {
    const embRes = await fetch(`https://drive.google.com/embeddedfolderview?id=${cfg.folderId}#list`);
    if (embRes.ok) {
      const html = await embRes.text();
      const entries: { id: string; kind: "spreadsheet" | "file"; title: string }[] = [];
      const linkRegex = /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRegex.exec(html)) !== null) {
        const href = m[1];
        const title = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        const parsed = extractDriveIdFromUrl(href);
        if (parsed.kind === "spreadsheet" || href.includes("/file/d/") || href.includes("open?id=")) {
          entries.push({
            id: parsed.id,
            kind: parsed.kind === "spreadsheet" ? "spreadsheet" : "file",
            title: title || "Matriculador_Drive",
          });
        }
      }

      entries.sort((a, b) => scoreCandidateFile({ name: b.title }) - scoreCandidateFile({ name: a.title }));

      for (const entry of entries) {
        const buf = await downloadDriveFileById(entry.id, entry.kind, entry.title, null, null);
        if (buf) {
          const ext = buf[0] === 0x50 && buf[1] === 0x4b ? ".xlsx" : "";
          const finalName = /\.(xlsx|csv)$/i.test(entry.title) ? entry.title : `${entry.title}${ext}`;
          return {
            buffer: buf,
            filename: finalName,
            fileId: entry.id,
            sourceChannel: "Carpeta Pública Google Drive",
          };
        }
      }
    } else {
      diagnostics.push(`Acceso público a carpeta Drive: HTTP ${embRes.status} (requiere permiso de lectura con enlace).`);
    }
  } catch {
    // ignorar error de red
  }

  const saEmail = getServiceAccountEmailForSharing();
  throw new Error(
    `No se pudo descargar automáticamente el archivo de la carpeta Google Drive (${cfg.folderUrl}) porque actualmente tiene acceso restringido. ` +
      `Para habilitar la lectura directa en vivo: en Google Drive configure la carpeta (o la planilla Matriculador dentro de ella) como "Cualquier persona con el enlace: Lector"` +
      (saEmail ? ` o compártala como Lector con ${saEmail}` : "") +
      `, o pegue el enlace directo de la planilla / suba el archivo descargado.`,
  );
}

/**
 * Sincroniza de forma segura e incremental los legajos estudiantiles a partir de un archivo Matriculador
 * (proveniente de Google Drive o de carga directa), preservando legajos existentes, notas, asistencias y PPI.
 */
export async function syncMatriculadorStudentsToDb(
  buffer: Buffer,
  meta: {
    filename: string;
    sourceChannel: string;
    fileId?: string;
    modifiedTime?: string;
    userId?: string;
    userEmail?: string;
    role?: string;
  },
): Promise<{ config: MatriculadorDriveConfig; stats: MatriculadorSyncStats }> {
  const parsed = await parseMatriculadorBuffer(buffer, meta.filename);
  if (parsed.students.length === 0) {
    throw new Error("El archivo Matriculador no contiene registros de estudiantes válidos.");
  }

  const db = await getDb();
  const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
  let activeCycle = cycles.find((c) => c.status === "activo") ?? cycles[0];
  if (!activeCycle) {
    const [createdCycle] = await db
      .insert(schema.schoolYears)
      .values({
        year: 2026,
        status: "activo",
        startDate: "2026-03-02",
        endDate: "2026-12-18",
      })
      .returning();
    activeCycle = createdCycle;
  }

  // Asegurar secciones existentes del ciclo activo e indexarlas por "yearLevel-divisionLetter"
  const existingSections = await db
    .select()
    .from(schema.sections)
    .where(eq(schema.sections.schoolYearId, activeCycle.id));

  const sectionMap = new Map<string, string>();
  for (const sec of existingSections) {
    sectionMap.set(`${sec.yearLevel}-${sec.divisionLetter}`, sec.id);
  }

  let inserted = 0;
  let updated = 0;
  let sectionChanges = 0;
  const todayIso = new Date().toISOString().slice(0, 10);

  for (const s of parsed.students) {
    const secKey = `${s.yearLevel}-${s.divisionLetter}`;
    let secId = sectionMap.get(secKey);
    if (!secId) {
      const [createdSec] = await db
        .insert(schema.sections)
        .values({
          schoolYearId: activeCycle.id,
          yearLevel: s.yearLevel,
          divisionLetter: s.divisionLetter,
          divisionNumber: s.divisionNumber,
          shift: s.shift,
          orientation: s.yearLevel <= 3 ? "Ciclo Básico" : "Ciencias Sociales",
        })
        .returning();
      secId = createdSec.id;
      sectionMap.set(secKey, secId);
    }

    const [existingStu] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.dni, s.dni))
      .limit(1);

    let studentId: string;

    if (!existingStu) {
      const enrollmentYear = inferLegajoYear(s.yearLevel, activeCycle.year);
      const gen = await generateLegajo(s.lastName, enrollmentYear);

      const [insStu] = await db
        .insert(schema.students)
        .values({
          legajo: gen.legajo,
          legajoYear: gen.legajoYear,
          legajoNumber: gen.legajoNumber,
          lastName: s.lastName,
          firstName: s.firstName,
          dni: s.dni,
          sex: s.sex,
          birthDate: s.birthDate,
          nationality: s.nationality,
          address: s.address,
          locality: s.locality,
          phone: s.phone,
          mobile: s.mobile,
          entryDate: `${enrollmentYear}-03-01`,
          status: "regular",
          source: "Google Drive · Matriculador",
        })
        .returning();

      studentId = insStu.id;
      inserted++;

      await db.insert(schema.enrollments).values({
        studentId,
        schoolYearId: activeCycle.id,
        sectionId: secId,
        status: "activa",
        condition: s.condition,
        startDate: todayIso,
      });

      await db.insert(schema.enrollmentMovements).values({
        studentId,
        schoolYearId: activeCycle.id,
        type: "inscripcion",
        toSectionId: secId,
        date: todayIso,
        reason: s.condition
          ? `${s.condition} (${meta.sourceChannel})`
          : `Sincronización Matriculador (${meta.sourceChannel})`,
        userId: meta.userId ?? null,
      });
    } else {
      studentId = existingStu.id;
      await db
        .update(schema.students)
        .set({
          lastName: s.lastName || existingStu.lastName,
          firstName: s.firstName || existingStu.firstName,
          sex: s.sex ?? existingStu.sex,
          birthDate: s.birthDate ?? existingStu.birthDate,
          nationality: s.nationality ?? existingStu.nationality,
          address: s.address ?? existingStu.address,
          locality: s.locality ?? existingStu.locality,
          phone: s.phone ?? existingStu.phone,
          mobile: s.mobile ?? existingStu.mobile,
          deletedAt: null,
          source: "Google Drive · Matriculador",
          updatedAt: new Date(),
        })
        .where(eq(schema.students.id, studentId));

      const [existingEnr] = await db
        .select()
        .from(schema.enrollments)
        .where(
          and(
            eq(schema.enrollments.studentId, studentId),
            eq(schema.enrollments.schoolYearId, activeCycle.id),
          ),
        )
        .limit(1);

      if (!existingEnr && existingStu.status === "regular") {
        await db.insert(schema.enrollments).values({
          studentId,
          schoolYearId: activeCycle.id,
          sectionId: secId,
          status: "activa",
          condition: s.condition,
          startDate: todayIso,
        });
      } else if (existingEnr && existingEnr.status === "activa" && existingEnr.sectionId !== secId) {
        await db
          .update(schema.enrollments)
          .set({
            sectionId: secId,
            condition: s.condition ?? existingEnr.condition,
          })
          .where(eq(schema.enrollments.id, existingEnr.id));

        await db.insert(schema.enrollmentMovements).values({
          studentId,
          schoolYearId: activeCycle.id,
          type: "cambio_seccion",
          fromSectionId: existingEnr.sectionId,
          toSectionId: secId,
          date: todayIso,
          reason: `Cambio de sección sincronizado desde Matriculador (${meta.sourceChannel})`,
          userId: meta.userId ?? null,
        });
        sectionChanges++;
      } else if (existingEnr && s.condition && s.condition !== existingEnr.condition) {
        await db
          .update(schema.enrollments)
          .set({ condition: s.condition })
          .where(eq(schema.enrollments.id, existingEnr.id));
      }

      updated++;
    }

    // Sincronizar responsables familiares si el estudiante aún no tenía responsables cargados
    if (s.guardians.length > 0) {
      const existingG = await db
        .select()
        .from(schema.studentGuardians)
        .where(eq(schema.studentGuardians.studentId, studentId));

      if (existingG.length === 0) {
        for (const g of s.guardians) {
          const [insG] = await db
            .insert(schema.guardians)
            .values({
              lastName: g.lastName,
              firstName: g.firstName,
              dni: g.dni,
              phone: g.phone,
              address: s.address,
            })
            .returning();
          await db
            .insert(schema.studentGuardians)
            .values({
              studentId,
              guardianId: insG.id,
              relationship: g.relationship,
              isPrimary: g.isPrimary,
              authorizedPickup: g.isPrimary,
            })
            .onConflictDoNothing();
        }
      }
    }
  }

  const stats: MatriculadorSyncStats = {
    totalProcessed: parsed.students.length,
    inserted,
    updated,
    sectionChanges,
    duplicatesSkipped: parsed.duplicates.length,
    exportDate: parsed.exportDate,
  };

  const nowIso = new Date().toISOString();
  const updatedConfig = await saveMatriculadorDriveConfig(
    {
      lastSyncAt: nowIso,
      lastFileName: meta.filename,
      lastFileId: meta.fileId ?? null,
      lastFileModifiedTime: meta.modifiedTime ?? null,
      lastSourceChannel: meta.sourceChannel,
      lastStats: stats,
      lastError: null,
    },
    meta.userId,
  );

  await recordAudit({
    userId: meta.userId,
    userEmail: meta.userEmail,
    role: meta.role,
    action: "matriculador.sync",
    entity: "students",
    after: {
      filename: meta.filename,
      sourceChannel: meta.sourceChannel,
      folderUrl: updatedConfig.folderUrl,
      stats,
    },
  });

  return { config: updatedConfig, stats };
}

export async function syncFromWorkspaceReferenceFile(meta?: {
  userId?: string;
  userEmail?: string;
  role?: string;
}) {
  const workspaceRef = path.resolve(process.cwd(), "..", "DOCENTES Y MATERIAS", "Matriculador");
  if (!fs.existsSync(workspaceRef)) {
    throw new Error("No se encontró la copia local de referencia del Matriculador.");
  }
  const buf = fs.readFileSync(workspaceRef);
  return syncMatriculadorStudentsToDb(buf, {
    filename: "Matriculador (Referencia Local Sincronizada)",
    sourceChannel: "Copia de referencia vinculada",
    ...meta,
  });
}
