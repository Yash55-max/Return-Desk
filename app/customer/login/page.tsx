import { redirect } from "next/navigation";
import { LoginCard } from "@frontend/components/login-card";
import { getSessionUser, listPublicDemoAccounts } from "@backend/services/auth";

export const dynamic = "force-dynamic";

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getSessionUser();
  if (user?.role === "customer") {
    redirect("/customer");
  }
  const { error } = await searchParams;

  return (
    <LoginCard
      role="customer"
      title="Customer sign in"
      subtitle="Submit a return request, upload product photos, and track your status."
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
