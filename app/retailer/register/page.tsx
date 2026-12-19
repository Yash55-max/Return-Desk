import { redirect } from "next/navigation";
import { RegisterCard } from "@frontend/components/register-card";
import { getServerSession } from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function RetailerRegisterPage() {
  const user = await getServerSession();
  if (user?.role === "retailer") {
    redirect("/retailer");
  }
  return <RegisterCard role="retailer" />;
}
