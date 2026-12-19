import { redirect } from "next/navigation";
import { LoginCard } from "@frontend/components/login-card";
import { getServerSession } from "@frontend/lib/api-server";
import { listPublicDemoAccounts } from "@backend/services/auth";

export const dynamic = "force-dynamic";

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getServerSession();
  if (user?.role === "customer") {
    redirect("/customer");
  }
  const { error } = await searchParams;

  return (
    <LoginCard
      role="customer"
      title="Customer sign in"
      subtitle="Upload your invoice and product photos to request a return and track status."
      redirectTo="/customer"
      demoAccounts={listPublicDemoAccounts("customer")}
      demoPassword="customer123"
      switchHref="/retailer/login"
      switchLabel="Staff / Retailer sign in"
      notice={
        error === "role"
          ? "Please sign in with a customer account to open the Customer Portal."
          : null
      }
    />
  );
}
