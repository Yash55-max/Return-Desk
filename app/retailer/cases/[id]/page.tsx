import { notFound, redirect } from "next/navigation";
import { CaseDetailClient } from "@frontend/components/case-detail-client";
import { getSessionUser } from "@backend/services/auth";
import { getCaseById } from "@backend/services/db";

export const dynamic = "force-dynamic";

export default async function RetailerCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/retailer/login");
  }
  if (user.role !== "retailer") {
    redirect("/retailer/login?error=role");
  }

  const { id } = await params;
  const found = getCaseById(id);
  if (!found) notFound();
  return <CaseDetailClient initialCase={found} />;
}
