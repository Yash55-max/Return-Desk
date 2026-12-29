import { redirect } from "next/navigation";
import { LoginCard } from "@frontend/components/login-card";
import { getServerSession } from "@frontend/lib/api-server";
import { listPublicDemoAccounts } from "@backend/services/auth";

export const dynamic = "force-dynamic";

export default async function RetailerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getServerSession();
  if (user?.role === "retailer") {
    redirect("/retailer");
  }
  const { error } = await searchParams;

  return (
    <LoginCard
      role="retailer"
      title="Retailer operations sign in"
      subtitle="Check return requests, matched invoices, fraud alerts, and next steps."
      redirectTo="/retailer"
      demoAccounts={listPublicDemoAccounts("retailer")}
      demoPassword="retailer123"
      switchHref="/customer/login"
      switchLabel="Customer sign in"
      notice={
        error === "role"
          ? "Please sign in with a retailer staff account to open the retailer portal."
          : null
      }
    />
  );
}
