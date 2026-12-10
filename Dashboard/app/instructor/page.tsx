import { redirect } from "next/navigation";
import Dashboard from "@/components/dashboard";
import { dashboardLocation, getCurrentUser, loginLocation, roleDashboardTarget } from "@/lib/auth";

export default async function InstructorDashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginLocation("/dashboard/instructor"));
  if (user.role !== "instructor") redirect(dashboardLocation(roleDashboardTarget(user.role)));
  return <Dashboard role="instructor" />;
}
