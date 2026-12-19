import { z } from "zod";
import { findOrderById } from "@backend/services/db";
import { computeDHashFromDataUrl } from "@backend/services/hash";
import type { Order, ReturnRequest } from "@backend/types";

export const returnRequestSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required"),
  customerId: z.string().trim().min(1, "Customer ID is required"),
  reason: z.enum(["damaged", "defective", "wrong_item", "changed_mind", "warranty"]),
  description: z.string().trim().min(5, "Please describe the issue (at least 5 characters)").max(1500),
  imageDataUrls: z
    .array(z.string().startsWith("data:image/"))
    .min(1, "Upload at least one product inspection photo")
    .max(5),
  invoiceNumber: z.string().trim().optional(),
  demoScenario: z.enum(["A", "B", "C", "D", "E"]).optional(),
});

export interface IntakeOutput {
  request: ReturnRequest;
  order: Order;
  imageHashes: string[];
  invoiceMismatch: boolean;
}

export async function runIntake(rawInput: unknown): Promise<IntakeOutput> {
  const parsed = returnRequestSchema.parse(rawInput);
  const order = findOrderById(parsed.orderId);

  if (!order) {
    throw new Error(`Order not found: ${parsed.orderId}`);
  }

  const submittedInvoice = parsed.invoiceNumber?.trim() || "";
  const invoiceMismatch =
    submittedInvoice.length > 0 &&
    submittedInvoice.toUpperCase() !== order.invoiceNumber.toUpperCase();

  const imageHashes: string[] = [];
  for (const dataUrl of parsed.imageDataUrls) {
    try {
      const hash = await computeDHashFromDataUrl(dataUrl);
      imageHashes.push(hash);
    } catch {
      imageHashes.push("0000000000000000");
    }
  }

  return {
    request: {
      ...parsed,
      orderId: order.id,
      customerId: parsed.customerId || order.customerId,
      invoiceNumber: submittedInvoice || undefined,
    },
    order,
    imageHashes,
    invoiceMismatch,
  };
}
