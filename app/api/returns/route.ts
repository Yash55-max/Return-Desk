import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser, toCustomerSummary } from "@backend/services/auth";
import { findOrderById, listCases } from "@backend/services/db";
import { runPipeline } from "@backend/services/pipeline";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const allCases = listCases();
  if (user.role === "retailer") {
    return NextResponse.json({ cases: allCases });
  }

  const ownCases = allCases
    .filter((c) => c.request.customerId === user.customerId)
    .map(toCustomerSummary);
  return NextResponse.json({ cases: ownCases });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to submit a return" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;

    if (user.role === "customer") {
      const orderId = typeof body.orderId === "string" ? body.orderId : "";
      const order = findOrderById(orderId);
      if (!order) {
        return NextResponse.json({ error: `Order not found: ${orderId}` }, { status: 404 });
      }
      if (order.customerId !== user.customerId) {
        return NextResponse.json(
          { error: "You can only submit returns for orders on your own account." },
          { status: 403 }
        );
      }
      body.customerId = user.customerId;
    }

    const created = await runPipeline(body);
    return NextResponse.json(
      user.role === "customer" ? toCustomerSummary(created) : created,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid return request payload",
          issues: err.issues,
        },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to process return";
    const status = message.startsWith("Order not found") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
