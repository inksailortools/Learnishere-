import { redirect } from "next/navigation";
import { dashboardLocation, getCurrentUser, loginLocation, roleDashboardTarget } from "@/lib/auth";

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginLocation("/dashboard"));
  redirect(dashboardLocation(roleDashboardTarget(user.role)));
}
