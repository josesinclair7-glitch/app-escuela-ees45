import { NextResponse } from "next/server";
import { requireUser, handleApiError } from "@/lib/rbac";
import { sendCompletaCarreraConfirmationEmail } from "@/lib/resend-mesa";

export async function POST(req: Request) {
  try {
    await requireUser(["conduccion"]);
    const body = await req.json();
    const { email, nombre, materia, fecha, hora, docentes } = body ?? {};

    if (!nombre || !materia || !fecha) {
      return NextResponse.json(
        { error: "Faltan datos obligatorios (nombre, materia, fecha)." },
        { status: 400 },
      );
    }

    const result = await sendCompletaCarreraConfirmationEmail({
      email,
      nombre: String(nombre),
      materia: String(materia),
      fecha: String(fecha),
      hora: hora ? String(hora) : null,
      docentes,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
