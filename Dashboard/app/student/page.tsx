import { redirect } from "next/navigation";
import Dashboard from "@/components/dashboard";
import { dashboardLocation, getCurrentUser, loginLocation, roleDashboardTarget } from "@/lib/auth";

export default async function StudentDashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginLocation("/dashboard/student"));
  if (user.role !== "student") redirect(dashboardLocation(roleDashboardTarget(user.role)));
  return <Dashboard role="student" />;
}
