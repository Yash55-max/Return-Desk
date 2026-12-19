import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, toCustomerSummary } from "@backend/services/auth";
import { getCaseById, updateCaseDecision } from "@backend/services/db";

const patchSchema = z.object({
  decision: z.enum(["approve", "override", "escalate"]),
  overrideAction: z
    .enum(["restock", "refurbish_resell", "repair", "recycle"])
    .optional(),
  note: z.string().trim().max(500).optional(),
  decidedBy: z.string().trim().max(80).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { id } = await context.params;
  const found = getCaseById(id);
  if (!found) {
    return NextResponse.json({ error: "Case not found" }, { status: 404 });
  }

  if (user.role === "customer") {
    if (found.request.customerId !== user.customerId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(toCustomerSummary(found));
  }

  return NextResponse.json(found);
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (user.role !== "retailer") {
    return NextResponse.json(
      { error: "Only retailer staff can approve, override, or escalate cases." },
      { status: 403 }
    );
  }

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchSchema.parse(body);

    const status =
      parsed.decision === "approve"
        ? "staff_approved"
        : parsed.decision === "override"
          ? "staff_overridden"
          : "held";

    const updated = updateCaseDecision(id, {
      status,
      overrideAction:
        parsed.decision === "override" ? parsed.overrideAction : undefined,
      staffDecision: {
        status,
        action:
          parsed.decision === "override" ? parsed.overrideAction : undefined,
        note: parsed.note,
        decidedBy: parsed.decidedBy || user.title || user.name,
        decidedAt: new Date().toISOString(),
      },
    });

    if (!updated) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }
    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid decision payload" },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Failed to update case" }, { status: 500 });
  }
}
