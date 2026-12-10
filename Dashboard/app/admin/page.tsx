import { redirect } from "next/navigation";
import Dashboard from "@/components/dashboard";
import { dashboardLocation, getCurrentUser, loginLocation, roleDashboardTarget } from "@/lib/auth";

export default async function AdminDashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginLocation("/dashboard/admin"));
  if (user.role !== "super_admin") redirect(dashboardLocation(roleDashboardTarget(user.role)));
  return <Dashboard role="admin" />;
}
