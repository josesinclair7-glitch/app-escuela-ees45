import { NextResponse } from "next/server";
import { requireUser, handleApiError, getLinkedStudentIds } from "@/lib/rbac";
import { getStudentCompletaCarreraOverview } from "@/lib/student-account";
import { getStudentAnnualBoletin } from "@/lib/annual-grades";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser(["estudiante"]);
    const linked = await getLinkedStudentIds(user.id);
    const studentId = linked[0] ?? null;

    if (!studentId) {
      return NextResponse.json({
        role: "estudiante",
        linked: false,
        overview: null,
        boletin: null,
      });
    }

    const overview = await getStudentCompletaCarreraOverview(studentId);
    const boletin =
      overview && !overview.student.isHistoricalExternal ? await getStudentAnnualBoletin(studentId) : null;

    return NextResponse.json({
      role: "estudiante",
      linked: true,
      overview,
      boletin,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
