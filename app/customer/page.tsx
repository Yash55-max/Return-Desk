import { redirect } from "next/navigation";
import { CustomerPortal } from "@frontend/components/customer-portal";
import {
  getServerCustomerNotifications,
  getServerCustomerReturns,
  getServerSession,
} from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage() {
  const user = await getServerSession();
  if (!user) redirect("/customer/login");
  if (user.role !== "customer") redirect("/customer/login?error=role");

  const [myReturns, initialNotifications] = await Promise.all([
    getServerCustomerReturns(),
    getServerCustomerNotifications(),
  ]);

  return (
    <CustomerPortal
      user={user}
      initialReturns={myReturns}
      initialNotifications={initialNotifications}
    />
  );
}
