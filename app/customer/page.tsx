import { redirect } from "next/navigation";
import { CustomerPortal } from "@frontend/components/customer-portal";
import { getSessionUser, toCustomerSummary } from "@backend/services/auth";
import { listCases, listOrders } from "@backend/services/db";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/customer/login");
  }
  if (user.role !== "customer") {
    redirect("/customer/login?error=role");
  }

  const orders = listOrders().filter((o) => o.customerId === user.customerId);
  const myReturns = listCases()
    .filter((c) => c.request.customerId === user.customerId)
    .map(toCustomerSummary);

  return (
    <CustomerPortal user={user} orders={orders} initialReturns={myReturns} />
  );
}
