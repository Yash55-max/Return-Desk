import { redirect } from "next/navigation";

export default async function DashboardDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/retailer/cases/${id}`);
}
