import { redirect } from "next/navigation";
import { CustomerPortal } from "@frontend/components/customer-portal";
import {
  getServerCustomerReturns,
  getServerSession,
} from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage() {
  const user = await getServerSession();
  if (!user) redirect("/customer/login");
  if (user.role !== "customer") redirect("/customer/login?error=role");

  const myReturns = await getServerCustomerReturns();

  return <CustomerPortal user={user} initialReturns={myReturns} />;
}
