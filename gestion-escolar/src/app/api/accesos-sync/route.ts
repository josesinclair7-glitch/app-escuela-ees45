import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireUser, handleApiError } from "@/lib/rbac";
import {
  getAccesosDriveConfig,
  saveAccesosDriveConfig,
  fetchAccesosAppFromGoogleDrive,
  syncAccesosAppToDb,
} from "@/lib/drive-accesos-sync";

/**
 * Fase 5 Módulo 6:
 * Endpoint exclusivo de CONDUCCIÓN (EOE y demás roles reciben 403 y jamás acceden al enlace de Google Drive).
 */
export async function GET() {
  try {
    await requireUser(["conduccion"]);
    const config = await getAccesosDriveConfig();
    return NextResponse.json({ config, canSync: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const contentType = req.headers.get("content-type") ?? "";

    // Subida directa de copia ACCESOS_APP_ESCUELA_45 (.xlsx o .csv)
    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Debe adjuntar el archivo ACCESOS_APP_ESCUELA_45 (.xlsx o .csv)" },
          { status: 400 },
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const res = await syncAccesosAppToDb(buffer, {
        filename: file.name,
        sourceChannel: "Archivo ACCESOS_APP_ESCUELA_45 (Google Drive)",
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    const body = await req.json().catch(() => ({}));
    if (body.mode === "local_referencia") {
      const candidates = [
        path.resolve(process.cwd(), "..", "referencia_stitch", "ACCESOS_APP_ESCUELA_45.xlsx"),
        path.resolve(process.cwd(), "referencia_stitch", "ACCESOS_APP_ESCUELA_45.xlsx"),
      ];
      const found = candidates.find((p) => fs.existsSync(p));
      if (!found) {
        return NextResponse.json(
          { error: "No se encontró el archivo ACCESOS_APP_ESCUELA_45.xlsx en la carpeta referencia_stitch." },
          { status: 404 },
        );
      }
      const buffer = fs.readFileSync(found);
      const res = await syncAccesosAppToDb(buffer, {
        filename: "ACCESOS_APP_ESCUELA_45.xlsx",
        sourceChannel: "referencia_stitch/ACCESOS_APP_ESCUELA_45.xlsx",
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.mode === "config") {
      const saved = await saveAccesosDriveConfig(
        {
          folderUrl: typeof body.folderUrl === "string" ? body.folderUrl : undefined,
          directFileUrl: typeof body.directFileUrl === "string" ? body.directFileUrl : undefined,
        },
        user.id,
      );
      return NextResponse.json({ ok: true, config: saved });
    }

    let cfg = await getAccesosDriveConfig();
    if (typeof body.folderUrl === "string" || typeof body.directFileUrl === "string") {
      cfg = await saveAccesosDriveConfig(
        {
          folderUrl: typeof body.folderUrl === "string" ? body.folderUrl : cfg.folderUrl,
          directFileUrl: typeof body.directFileUrl === "string" ? body.directFileUrl : cfg.directFileUrl,
        },
        user.id,
      );
    }

    try {
      const fetched = await fetchAccesosAppFromGoogleDrive(cfg);
      const res = await syncAccesosAppToDb(fetched.buffer, {
        filename: fetched.filename,
        sourceChannel: fetched.sourceChannel,
        userId: user.id,
        userEmail: user.email,
        role: user.role,
      });
      return NextResponse.json({ ok: true, ...res });
    } catch (syncErr) {
      const errMsg =
        syncErr instanceof Error ? syncErr.message : "No se pudo descargar ACCESOS_APP_ESCUELA_45 desde Google Drive.";
      const updatedCfg = await saveAccesosDriveConfig({ lastError: errMsg }, user.id);
      return NextResponse.json({ error: errMsg, config: updatedCfg }, { status: 422 });
    }
  } catch (err) {
    return handleApiError(err);
  }
}
