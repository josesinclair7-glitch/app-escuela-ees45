import "server-only";
import crypto from "node:crypto";
import { getDb, schema } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { parseAccesosAppBuffer } from "./accesos-app-parser";
import { recordAudit } from "./audit";
import { getCachedConduccionDriveToken } from "./auth";
import { extractDriveIdFromUrl, DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID, DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL } from "./drive-matriculador-sync";

const SETTINGS_KEY = "accesos_app_drive_config";
export const TARGET_ACCESOS_FILENAME = "ACCESOS_APP_ESCUELA_45";

export interface AccesosSyncStats {
  totalProcessed: number;
  staffInserted: number;
  staffUpdated: number;
  usersInvited: number;
  usersLinked: number;
  preceptorSectionsAssigned: number;
  warningsCount: number;
}

export interface AccesosDriveConfig {
  folderUrl: string;
  folderId: string;
  directFileUrl: string;
  lastSyncAt: string | null;
  lastFileName: string | null;
  lastSourceChannel: string | null;
  lastStats: AccesosSyncStats | null;
  lastError: string | null;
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

export async function getAccesosDriveConfig(): Promise<AccesosDriveConfig> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, SETTINGS_KEY)).limit(1);
  const raw = row && typeof row.value === "object" && row.value !== null ? (row.value as Record<string, any>) : {};
  const folderUrl =
    typeof raw.folderUrl === "string" && raw.folderUrl.trim()
      ? raw.folderUrl.trim()
      : DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL;
  return {
    folderUrl,
    folderId: extractDriveIdFromUrl(folderUrl).id || DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID,
    directFileUrl: typeof raw.directFileUrl === "string" ? raw.directFileUrl.trim() : "",
    lastSyncAt: typeof raw.lastSyncAt === "string" ? raw.lastSyncAt : null,
    lastFileName: typeof raw.lastFileName === "string" ? raw.lastFileName : null,
    lastSourceChannel: typeof raw.lastSourceChannel === "string" ? raw.lastSourceChannel : null,
    lastStats: raw.lastStats ?? null,
    lastError: typeof raw.lastError === "string" ? raw.lastError : null,
  };
}

export async function saveAccesosDriveConfig(
  partial: Partial<AccesosDriveConfig>,
  userId?: string,
): Promise<AccesosDriveConfig> {
  const db = await getDb();
  const current = await getAccesosDriveConfig();
  const nextFolderUrl = partial.folderUrl?.trim() || current.folderUrl || DEFAULT_MATRICULADOR_DRIVE_FOLDER_URL;
  const next: AccesosDriveConfig = {
    ...current,
    ...partial,
    folderUrl: nextFolderUrl,
    folderId: extractDriveIdFromUrl(nextFolderUrl).id || DEFAULT_MATRICULADOR_DRIVE_FOLDER_ID,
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

async function downloadDriveFile(
  fileId: string,
  kindHint: "spreadsheet" | "file",
  bearerToken: string | null,
  apiKey: string | null,
): Promise<Buffer | null> {
  const headers: Record<string, string> = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {};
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
    const mediaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media${keyQs}`,
      { headers },
    );
    if (mediaRes.ok) return Buffer.from(await mediaRes.arrayBuffer());
  }

  const urls = [
    `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`,
    `https://docs.google.com/spreadsheets/d/${fileId}/export?format=csv`,
    `https://drive.google.com/uc?export=download&id=${fileId}`,
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers, redirect: "follow" });
      if (!r.ok) continue;
      if ((r.headers.get("content-type") ?? "").toLowerCase().includes("text/html")) continue;
      const arr = await r.arrayBuffer();
      if (arr.byteLength > 64) return Buffer.from(arr);
    } catch {
      // continuar
    }
  }
  return null;
}

export async function fetchAccesosAppFromGoogleDrive(cfg: AccesosDriveConfig): Promise<{
  buffer: Buffer;
  filename: string;
  sourceChannel: string;
}> {
  const oauthToken = getCachedConduccionDriveToken();
  const saToken = await mintServiceAccountDriveToken();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY || null;

  if (cfg.directFileUrl) {
    const parsed = extractDriveIdFromUrl(cfg.directFileUrl);
    if (parsed.kind !== "folder") {
      const buf = await downloadDriveFile(parsed.id, parsed.kind, oauthToken || saToken, apiKey);
      if (buf) {
        return {
          buffer: buf,
          filename: `${TARGET_ACCESOS_FILENAME}${buf[0] === 0x50 ? ".xlsx" : ".csv"}`,
          sourceChannel: "Enlace directo ACCESOS_APP_ESCUELA_45 (Google Drive)",
        };
      }
    }
  }

  const authAttempts = [
    oauthToken ? { label: "OAuth Conducción", token: oauthToken, key: null } : null,
    saToken ? { label: "Cuenta de Servicio", token: saToken, key: null } : null,
    apiKey ? { label: "API Key", token: null, key: apiKey } : null,
  ].filter(Boolean) as { label: string; token: string | null; key: string | null }[];

  for (const att of authAttempts) {
    try {
      const q = encodeURIComponent(
        `'${cfg.folderId}' in parents and name contains 'ACCESOS_APP' and trashed = false`,
      );
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType)&includeItemsFromAllDrives=true&supportsAllDrives=true${
        att.key ? `&key=${encodeURIComponent(att.key)}` : ""
      }`;
      const res = await fetch(url, {
        headers: att.token ? { Authorization: `Bearer ${att.token}` } : {},
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { files?: { id: string; name: string; mimeType: string }[] };
      const chosen = (data.files ?? []).find((f) =>
        f.name.toUpperCase().includes("ACCESOS_APP"),
      );
      if (!chosen) continue;
      const kind = chosen.mimeType === "application/vnd.google-apps.spreadsheet" ? "spreadsheet" : "file";
      const buf = await downloadDriveFile(chosen.id, kind, att.token, att.key);
      if (buf) {
        return {
          buffer: buf,
          filename: chosen.name,
          sourceChannel: `Carpeta Drive (${att.label})`,
        };
      }
    } catch {
      // continuar
    }
  }

  // Fallback si la carpeta es pública con enlace
  try {
    const emb = await fetch(`https://drive.google.com/embeddedfolderview?id=${cfg.folderId}#list`);
    if (emb.ok) {
      const html = await emb.text();
      const linkRegex = /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRegex.exec(html)) !== null) {
        const href = m[1];
        const title = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (!title.toUpperCase().includes("ACCESOS_APP")) continue;
        const parsed = extractDriveIdFromUrl(href);
        const buf = await downloadDriveFile(
          parsed.id,
          parsed.kind === "spreadsheet" ? "spreadsheet" : "file",
          null,
          null,
        );
        if (buf) {
          return {
            buffer: buf,
            filename: title,
            sourceChannel: "Carpeta Pública Google Drive",
          };
        }
      }
    }
  } catch {
    // ignorar
  }

  throw new Error(
    `No se pudo leer automáticamente el archivo ${TARGET_ACCESOS_FILENAME} desde la carpeta Google Drive (${cfg.folderUrl}). ` +
      `Verifique que la carpeta/archivo tenga permiso de lectura ("Cualquier persona con el enlace: Lector") o pegue el enlace directo / suba el archivo ${TARGET_ACCESOS_FILENAME}.`,
  );
}

/**
 * Sincroniza legajos docentes (`staff`) y cuentas institucionales `@abc.gob.ar` (`users` en estado `invitado`
 * que se activan automáticamente al acreditarse en el primer inicio de sesión), asignando cursos/materias.
 */
export async function syncAccesosAppToDb(
  buffer: Buffer,
  meta: {
    filename: string;
    sourceChannel: string;
    userId?: string;
    userEmail?: string;
    role?: string;
  },
): Promise<{ config: AccesosDriveConfig; stats: AccesosSyncStats; warnings: string[] }> {
  const { rows, warnings } = await parseAccesosAppBuffer(buffer, meta.filename);
  if (!rows.length) {
    throw new Error(`El archivo ${TARGET_ACCESOS_FILENAME} no contiene filas válidas de personal.`);
  }

  const db = await getDb();
  const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
  const activeCycle = cycles.find((c) => c.status === "activo") ?? cycles[0];
  const cycleSections = activeCycle
    ? await db.select().from(schema.sections).where(eq(schema.sections.schoolYearId, activeCycle.id))
    : [];
  const secByLabel = new Map(cycleSections.map((s) => [`${s.yearLevel}°${s.divisionLetter}`, s.id]));

  const existingStaff = await db.select().from(schema.staff);
  let staffInserted = 0;
  let staffUpdated = 0;
  let usersInvited = 0;
  let usersLinked = 0;
  let preceptorSectionsAssigned = 0;

  for (const r of rows) {
    // Buscar legajo existente por CUIL, DNI, correo ABC o nombre completo
    const match = existingStaff.find((st) => {
      if (r.cuil && st.cuil && st.cuil.replace(/\D/g, "") === r.cuil.replace(/\D/g, "")) return true;
      if (r.dni && st.dni && st.dni.replace(/\D/g, "") === r.dni.replace(/\D/g, "")) return true;
      if (r.email && st.email && st.email.toLowerCase() === r.email) return true;
      return (
        st.lastName.toUpperCase() === r.lastName.toUpperCase() &&
        st.firstName.toUpperCase() === r.firstName.toUpperCase()
      );
    });

    let staffId: string;
    if (match) {
      await db
        .update(schema.staff)
        .set({
          dni: r.dni ?? match.dni,
          cuil: r.cuil ?? match.cuil,
          birthDate: r.birthDate ?? match.birthDate,
          email: r.email ?? match.email,
          phone: r.phone ?? match.phone,
          position: r.position || match.position,
          revista: r.revista ?? match.revista,
          notes: r.notes ?? match.notes,
        })
        .where(eq(schema.staff.id, match.id));
      staffId = match.id;
      staffUpdated++;
    } else {
      const [created] = await db
        .insert(schema.staff)
        .values({
          lastName: r.lastName,
          firstName: r.firstName,
          dni: r.dni,
          cuil: r.cuil,
          birthDate: r.birthDate,
          email: r.email,
          phone: r.phone,
          position: r.position,
          revista: r.revista,
          canEditApp: true,
          source: "ACCESOS_APP_ESCUELA_45",
          notes: r.notes,
        })
        .returning();
      staffId = created.id;
      existingStaff.push(created);
      staffInserted++;
    }

    // Habilitar cuenta institucional @abc.gob.ar en estado "invitado" (se acredita al iniciar sesión)
    if (r.email && r.email.endsWith("@abc.gob.ar")) {
      const [exUser] = await db.select().from(schema.users).where(eq(schema.users.email, r.email)).limit(1);
      let userId: string;
      if (exUser) {
        await db
          .update(schema.users)
          .set({
            staffId,
            name: r.fullName || exUser.name,
            role: exUser.status === "revocado" ? exUser.role : r.role,
          })
          .where(eq(schema.users.id, exUser.id));
        userId = exUser.id;
        usersLinked++;
      } else {
        const [newUser] = await db
          .insert(schema.users)
          .values({
            email: r.email,
            name: r.fullName,
            role: r.role,
            status: "invitado",
            staffId,
            createdBy: meta.userId ?? null,
          })
          .returning();
        userId = newUser.id;
        usersInvited++;
      }

      // Si es preceptor y tiene cursos especificados, vincular hasta máximo 2 cursos
      if (r.role === "preceptor" && r.courseLabels.length > 0) {
        const targetSecIds = r.courseLabels
          .map((lbl) => secByLabel.get(lbl))
          .filter((v): v is string => Boolean(v))
          .slice(0, 2);
        if (targetSecIds.length > 0) {
          await db.delete(schema.userSections).where(eq(schema.userSections.userId, userId));
          for (const sid of targetSecIds) {
            await db.insert(schema.userSections).values({ userId, sectionId: sid }).onConflictDoNothing();
          }
          preceptorSectionsAssigned += targetSecIds.length;
        }
      }
    }

    // Si es docente con materias indicadas y cursos existentes, intentar vincular asignaciones vacantes/coincidentes
    if (r.role === "docente" && activeCycle && r.subjectNames.length > 0 && r.courseLabels.length > 0) {
      const allCs = await db
        .select({
          csId: schema.courseSubjects.id,
          sectionId: schema.courseSubjects.sectionId,
          subjectName: schema.subjects.name,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .where(eq(schema.courseSubjects.schoolYearId, activeCycle.id));

      for (const lbl of r.courseLabels) {
        const sid = secByLabel.get(lbl);
        if (!sid) continue;
        for (const sName of r.subjectNames) {
          const normTarget = sName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
          const csMatch = allCs.find(
            (c) =>
              c.sectionId === sid &&
              c.subjectName
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .toUpperCase()
                .includes(normTarget),
          );
          if (!csMatch) continue;
          const existingTa = await db
            .select()
            .from(schema.teachingAssignments)
            .where(
              and(
                eq(schema.teachingAssignments.courseSubjectId, csMatch.csId),
                eq(schema.teachingAssignments.active, true),
              ),
            )
            .limit(1);
          if (existingTa.length === 0) {
            await db.insert(schema.teachingAssignments).values({
              courseSubjectId: csMatch.csId,
              staffId,
              revista: r.revista ?? "TITULAR",
              source: "ACCESOS_APP_ESCUELA_45",
              active: true,
            });
          }
        }
      }
    }
  }

  const stats: AccesosSyncStats = {
    totalProcessed: rows.length,
    staffInserted,
    staffUpdated,
    usersInvited,
    usersLinked,
    preceptorSectionsAssigned,
    warningsCount: warnings.length,
  };

  const config = await saveAccesosDriveConfig(
    {
      lastSyncAt: new Date().toISOString(),
      lastFileName: meta.filename,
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
    action: "accesos_app.sync",
    entity: "staff",
    after: { filename: meta.filename, sourceChannel: meta.sourceChannel, stats },
  });

  return { config, stats, warnings };
}
