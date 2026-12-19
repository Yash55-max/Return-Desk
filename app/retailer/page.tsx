import { redirect } from "next/navigation";
import { DashboardClient } from "@frontend/components/dashboard-client";
import { getSessionUser } from "@backend/services/auth";
import { listCases } from "@backend/services/db";

export const dynamic = "force-dynamic";

export default async function RetailerPortalPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/retailer/login");
  }
  if (user.role !== "retailer") {
    redirect("/retailer/login?error=role");
  }

  const cases = listCases();
  return <DashboardClient initialCases={cases} />;
}
