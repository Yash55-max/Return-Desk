import { redirect } from "next/navigation";
import { DashboardClient } from "@frontend/components/dashboard-client";
import { getServerRetailerCases, getServerSession } from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function RetailerPortalPage() {
  const user = await getServerSession();
  if (!user) redirect("/retailer/login");
  if (user.role !== "retailer") redirect("/retailer/login?error=role");

  const cases = await getServerRetailerCases();
  return <DashboardClient initialCases={cases} user={user} />;
}
