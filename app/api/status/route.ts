import { NextResponse } from "next/server";
import { getSessionUser } from "@backend/services/auth";
import { listOrders } from "@backend/services/db";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const orders = listOrders();
  return NextResponse.json({
    orders:
      user.role === "retailer"
        ? orders
        : orders.filter((o) => o.customerId === user.customerId),
  });
}
