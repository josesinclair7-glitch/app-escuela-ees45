import "server-only";

export interface SendMesaEmailPayload {
  email?: string | null;
  nombre: string;
  materia: string;
  fecha: string;
  hora?: string | null;
  docentes?: string[] | string | null;
}

export interface SendMesaEmailResult {
  ok: true;
  emailSent: boolean;
  fallback: boolean;
  message: string;
  resendId?: string;
}

/**
 * Bloque 5: Envío real de correo de confirmación de Mesa Completa Carrera mediante Resend API.
 * Lee exclusivamente `process.env.RESEND_API_KEY` (jamás hardcodeada).
 * Si `RESEND_API_KEY` no está configurada aún en Vercel, opera en modo respaldo sin fallar.
 */
export async function sendCompletaCarreraConfirmationEmail(
  payload: SendMesaEmailPayload,
): Promise<SendMesaEmailResult> {
  const toEmail = String(payload.email ?? "").trim().toLowerCase();
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return {
      ok: true,
      emailSent: false,
      fallback: true,
      message: "Mesa confirmada en el panel (sin correo electrónico registrado para el estudiante).",
    };
  }

  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) {
    return {
      ok: true,
      emailSent: false,
      fallback: true,
      message: "Mesa confirmada y notificada en el panel (configurar RESEND_API_KEY en Vercel para envío por email)",
    };
  }

  const fromEmail =
    (process.env.RESEND_FROM_EMAIL ?? "").trim() || "E.E.S. N° 45 <onboarding@resend.dev>";

  const docentesStr = Array.isArray(payload.docentes)
    ? payload.docentes.filter(Boolean).join(" / ")
    : String(payload.docentes ?? "").trim();

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #cbd5e1;border-radius:12px;background:#ffffff;color:#0f172a;">
      <h2 style="margin:0 0 6px;color:#0f172a;">Escuela de Educación Secundaria N° 45</h2>
      <p style="margin:0 0 18px;font-size:13px;color:#475569;">Programa Completa Carrera — Confirmación de Mesa Examinadora</p>
      <p style="font-size:14px;">Hola <strong>${payload.nombre}</strong>,</p>
      <p style="font-size:14px;">Te informamos que tu mesa examinadora ha sido programada con estado <strong style="color:#059669;">Confirmada</strong>:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;width:38%;">Materia a rendir</td>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;">${payload.materia}</td>
        </tr>
        <tr>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Día</td>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;">${payload.fecha}</td>
        </tr>
        <tr>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Horario exacto</td>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;">${payload.hora || "A confirmar en establecimiento"}</td>
        </tr>
        <tr>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Docente(s) / Tribunal</td>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;">${docentesStr || "Tribunal institucional designado"}</td>
        </tr>
        <tr>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Estado</td>
          <td style="padding:8px 10px;border:1px solid #e2e8f0;color:#059669;font-weight:bold;">Confirmada</td>
        </tr>
      </table>
      <p style="font-size:13px;color:#475569;">Recordá presentarte con tu DNI en el establecimiento 15 minutos antes del horario indicado. También podés consultar tus mesas ingresando al Portal Estudiante de la E.E.S. N° 45.</p>
    </div>
  `;

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: `Mesa Examinadora Confirmada: ${payload.materia} — E.E.S. N° 45`,
        html,
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.warn("[resend] aviso envío email:", data);
      return {
        ok: true,
        emailSent: false,
        fallback: true,
        message: `Mesa confirmada en el panel (aviso de Resend: ${data?.message || resp.statusText}).`,
      };
    }

    return {
      ok: true,
      emailSent: true,
      fallback: false,
      resendId: data?.id,
      message: `Mesa confirmada y correo enviado correctamente a ${toEmail}.`,
    };
  } catch (err) {
    console.warn("[resend] error de red:", err);
    return {
      ok: true,
      emailSent: false,
      fallback: true,
      message: "Mesa confirmada y notificada en el panel (no se pudo contactar el servicio de email en este instante).",
    };
  }
}
