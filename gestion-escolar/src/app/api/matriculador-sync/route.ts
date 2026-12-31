import { NextResponse } from "next/server";
import { requireUser, handleApiError } from "@/lib/rbac";
import {
  getMatriculadorDriveConfig,
  saveMatriculadorDriveConfig,
  fetchLatestMatriculadorFromGoogleDrive,
  syncMatriculadorStudentsToDb,
  syncFromWorkspaceReferenceFile,
  getServiceAccountEmailForSharing,
} from "@/lib/drive-matriculador-sync";

export async function GET() {
  try {
    // Fase 5 Módulo 6 + Fase 11 Módulo 3: Fuente de datos principal (Google Drive) EXCLUSIVA de Conducción (bloqueada para Preceptor y EOE)
    const user = await requireUser(["conduccion"]);
    const config = await getMatriculadorDriveConfig();
    return NextResponse.json({
      config,
      canSync: true,
      serviceAccountEmail: getServiceAccountEmailForSharing(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const contentType = req.headers.get("content-type") ?? "";

    // 1. Subida directa de archivo Matriculador (.xlsx o .csv) descargado desde la carpeta de Google Drive
    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Debe adjuntar un archivo Matriculador (.xlsx o .csv)" }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const result = await syncMatriculadorStudentsToDb(buffer, {
        filename: file.name,
        sourceChannel: "Archivo Matriculador (Google Drive)",
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const body = await req.json().catch(() => ({}));

    // 2. Guardar configuración de URL de carpeta / enlace directo / autoSync
    if (body.mode === "config") {
      const saved = await saveMatriculadorDriveConfig(
        {
          folderUrl: typeof body.folderUrl === "string" ? body.folderUrl : undefined,
          directFileUrl: typeof body.directFileUrl === "string" ? body.directFileUrl : undefined,
          autoSyncEnabled: typeof body.autoSyncEnabled === "boolean" ? body.autoSyncEnabled : undefined,
        },
        user.id,
      );
      return NextResponse.json({ ok: true, config: saved });
    }

    // 3. Re-sincronizar contra la copia de referencia local del Matriculador
    if (body.mode === "workspace_reference") {
      const result = await syncFromWorkspaceReferenceFile({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    // 4. Sincronización directa en vivo desde la carpeta de Google Drive configurada
    let cfg = await getMatriculadorDriveConfig();
    if (typeof body.folderUrl === "string" || typeof body.directFileUrl === "string") {
      cfg = await saveMatriculadorDriveConfig(
        {
          folderUrl: typeof body.folderUrl === "string" ? body.folderUrl : cfg.folderUrl,
          directFileUrl: typeof body.directFileUrl === "string" ? body.directFileUrl : cfg.directFileUrl,
        },
        user.id,
      );
    }

    // Si es un chequeo automático silencioso y ya se sincronizó hace menos de 15 minutos, omitir
    if (body.silentAutoCheck) {
      if (!cfg.autoSyncEnabled) {
        return NextResponse.json({ ok: true, skipped: true, config: cfg });
      }
      if (cfg.lastSyncAt && Date.now() - new Date(cfg.lastSyncAt).getTime() < 15 * 60 * 1000) {
        return NextResponse.json({ ok: true, skipped: true, config: cfg });
      }
    }

    try {
      const fetched = await fetchLatestMatriculadorFromGoogleDrive(cfg);
      const result = await syncMatriculadorStudentsToDb(fetched.buffer, {
        filename: fetched.filename,
        sourceChannel: fetched.sourceChannel,
        fileId: fetched.fileId,
        modifiedTime: fetched.modifiedTime,
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...result });
    } catch (syncErr) {
      const errMsg = syncErr instanceof Error ? syncErr.message : "No se pudo conectar con la carpeta de Google Drive.";
      const updatedCfg = await saveMatriculadorDriveConfig({ lastError: errMsg }, user.id);
      if (body.silentAutoCheck) {
        return NextResponse.json({ ok: false, silent: true, config: updatedCfg });
      }
      return NextResponse.json({ error: errMsg, config: updatedCfg }, { status: 422 });
    }
  } catch (err) {
    return handleApiError(err);
  }
}
