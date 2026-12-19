import { redirect } from "next/navigation";
import { RegisterCard } from "@frontend/components/register-card";
import { getServerSession } from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function CustomerRegisterPage() {
  const user = await getServerSession();
  if (user?.role === "customer") {
    redirect("/customer");
  }
  return <RegisterCard role="customer" />;
}
