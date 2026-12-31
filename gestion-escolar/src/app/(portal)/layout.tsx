import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getDb, schema } from "@/db";
import { desc } from "drizzle-orm";
import AppShell from "@/components/AppShell";
import OfflineSyncProvider from "@/components/OfflineSyncProvider";
import DailyWelcomeModal from "@/components/DailyWelcomeModal";
import EnrollmentMovementModal from "@/components/EnrollmentMovementModal";
import SessionInactivityGuard from "@/components/SessionInactivityGuard";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const db = await getDb();
  const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
  const active = cycles.find((c) => c.status === "activo") ?? cycles[0];

  return (
    <AppShell
      user={{
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        role: session.user.role,
        isTest: session.user.isTest,
      }}
      activeCycleYear={active?.year ?? 2026}
    >
      <OfflineSyncProvider>
        <SessionInactivityGuard />
        <DailyWelcomeModal
          user={{
            id: session.user.id,
            name: session.user.name,
            role: session.user.role,
          }}
        />
        <EnrollmentMovementModal role={session.user.role} />
        {children}
      </OfflineSyncProvider>
    </AppShell>
  );
}
