import { notFound, redirect } from "next/navigation";
import { CaseDetailClient } from "@frontend/components/case-detail-client";
import { getServerCaseById, getServerSession } from "@frontend/lib/api-server";

export const dynamic = "force-dynamic";

export default async function RetailerCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getServerSession();
  if (!user) redirect("/retailer/login");
  if (user.role !== "retailer") redirect("/retailer/login?error=role");

  const { id } = await params;
  const found = await getServerCaseById(id);
  if (!found) notFound();
  return <CaseDetailClient initialCase={found} user={user} />;
}
