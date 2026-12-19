import { generateTextReport, getAiStatus } from "@backend/services/ai";
import { getMockReport } from "@backend/services/db";
import type {
  Action,
  CaseStatus,
  DamageResult,
  EligibilityResult,
  FraudResult,
  Order,
  Recommendation,
  RecoveryOption,
  ReturnRequest,
} from "@backend/types";

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeRecoveryOptions(
  order: Order,
  damage: DamageResult
): RecoveryOption[] {
  const price = order.price;
  const sev = damage.severity;
  const missingCount = damage.missingParts.length;
  const logistics = 18;

  // Severity-band economics directly matching agents.md section 5.5
  const restockResale = sev <= 1 ? price * 0.95 : sev <= 4 ? price * 0.45 : price * 0.15;
  const restockCost = logistics + missingCount * 12 + (sev <= 1 ? 8 : 65);

  const refurbResale =
    sev <= 1 ? price * 0.85 : sev <= 4 ? price * 0.72 : sev <= 7 ? price * 0.50 : price * 0.25;
  const refurbCost = logistics + missingCount * 8 + (sev <= 4 ? price * 0.06 : 110);

  const repairResale =
    sev <= 4 ? price * 0.68 : sev <= 7 ? price * 0.62 : price * 0.35;
  const repairCost = logistics + missingCount * 10 + price * (sev >= 5 && sev <= 7 ? 0.16 : sev > 7 ? 0.42 : 0.18);

  const recycleResale = price * 0.10;
  const recycleCost = 10;

  const options: RecoveryOption[] = [
    {
      action: "restock",
      expectedResale: roundCurrency(restockResale),
      processingCost: roundCurrency(restockCost),
      netValue: roundCurrency(restockResale - restockCost),
      note:
        sev <= 1
          ? "Resalable open-box condition; minimal inspection cost."
          : "Unsuitable as A-stock due to visible wear or damage.",
    },
    {
      action: "refurbish_resell",
      expectedResale: roundCurrency(refurbResale),
      processingCost: roundCurrency(refurbCost),
      netValue: roundCurrency(refurbResale - refurbCost),
      note:
        sev >= 2 && sev <= 4
          ? "Cosmetic buffing and repacking recovers ~72% resale value."
          : "Secondary-grade resale yields less than optimal path.",
    },
    {
      action: "repair",
      expectedResale: roundCurrency(repairResale),
      processingCost: roundCurrency(repairCost),
      netValue: roundCurrency(repairResale - repairCost),
      note:
        sev >= 5 && sev <= 7
          ? "Parts replacement restores certified refurbished value."
          : sev > 7
            ? "Repair cost exceeds likely post-repair market value."
            : "Unnecessary bench repair for minor cosmetic condition.",
    },
    {
      action: "recycle",
      expectedResale: roundCurrency(recycleResale),
      processingCost: roundCurrency(recycleCost),
      netValue: roundCurrency(recycleResale - recycleCost),
      note:
        sev >= 8
          ? "Severe damage makes component salvage the highest net return."
          : "Salvage value only — retain as fallback if unit fails QA.",
    },
  ];

  // If severe (8-10), ensure recycle isn't penalized behind damaged restock
  return options.sort((a, b) => b.netValue - a.netValue);
}

export function routeStatus(
  eligibility: EligibilityResult,
  fraud: FraudResult,
  damage?: DamageResult
): CaseStatus {
  if (eligibility.verdict === "not_eligible") return "rejected";
  if (fraud.level === "high") return "held";
  if (
    fraud.level === "medium" ||
    eligibility.verdict === "needs_review" ||
    (damage && !damage.descriptionMatchesImage)
  ) {
    return "needs_review";
  }
  return "auto_approved";
}

function inferScenarioKey(req: ReturnRequest): "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | null {
  if (req.demoScenario) return req.demoScenario;
  if (req.orderId === "ORD-1041") return "A";
  if (req.orderId === "ORD-1042") return "B";
  if (req.orderId === "ORD-1043") return "C";
  if (req.orderId === "ORD-1044") return "D";
  if (req.orderId === "ORD-1045") return "E";
  return null;
}

const REPORT_SYSTEM_PROMPT = `You are a warehouse returns operations analyst writing a concise triage brief for staff.
Write clean Markdown under 150 words using EXACTLY these five level-2 headings:
## Summary
## Evidence
## Recommended Action
## Risk Notes
## Suggested Next Step

Be factual, cite exact order IDs, fraud codes, weights, policy clauses, and dollar figures provided. Never invent facts.`;

function buildFallbackMarkdown(
  order: Order,
  eligibility: EligibilityResult,
  damage: DamageResult,
  fraud: FraudResult,
  best: RecoveryOption,
  status: CaseStatus
): string {
  const flagLines =
    fraud.flags.length > 0
      ? fraud.flags.map((f) => `- \`${f.code}\` (+${f.weight}): ${f.detail}`).join("\n")
      : "- No fraud flags triggered.";
  return [
    `## Summary`,
    `Order \`${order.id}\` (${order.product}, $${order.price}) routed to **${status.replace("_", " ")}**. Eligibility: **${eligibility.verdict.replace("_", " ")}**.`,
    ``,
    `## Evidence`,
    `- Vision inspection: ${damage.damageType} (severity **${damage.severity}/10**), claim matches photo: **${damage.descriptionMatchesImage ? "Yes" : "No"}**.`,
    `- ${damage.summary}`,
    flagLines,
    ``,
    `## Recommended Action`,
    `**${best.action.replace("_", " ")}** yields estimated net recovery of **$${best.netValue.toFixed(2)}**. ${best.note}`,
    ``,
    `## Risk Notes`,
    `Fraud score **${fraud.riskScore}/100 (${fraud.level})**. Policy reference: ${eligibility.policyClause}`,
    ``,
    `## Suggested Next Step`,
    status === "auto_approved"
      ? "Generate return label and queue item for assigned processing bay."
      : status === "rejected"
        ? "Notify customer with cited policy clause."
        : "Complete human verification before releasing refund credit.",
  ].join("\n");
}

export async function runDecision(
  req: ReturnRequest,
  order: Order,
  eligibility: EligibilityResult,
  damage: DamageResult,
  fraud: FraudResult
): Promise<{ recommendation: Recommendation; status: CaseStatus }> {
  const options = computeRecoveryOptions(order, damage);
  const best = options[0];
  const status = routeStatus(eligibility, fraud, damage);

  const confidence =
    fraud.level === "high"
      ? 0.91
      : damage.descriptionMatchesImage && eligibility.verdict === "eligible"
        ? 0.93
        : 0.78;

  const aiStatus = getAiStatus();
  let report: string | null = null;
  let reportSource: Recommendation["reportSource"] = "mock_fallback";

  if (aiStatus.mode === "live") {
    const prompt = JSON.stringify(
      {
        order: {
          id: order.id,
          product: order.product,
          price: order.price,
          serial: order.serial,
          invoiceNumber: order.invoiceNumber,
          deliveryDate: order.deliveryDate,
        },
        reason: req.reason,
        description: req.description,
        routedStatus: status,
        eligibility,
        damage,
        fraud,
        recommendedAction: best,
        rankedOptions: options,
      },
      null,
      2
    );
    const res = await generateTextReport({
      systemPrompt: REPORT_SYSTEM_PROMPT,
      userPrompt: prompt,
    });
    if (res) {
      report = res.text;
      reportSource = "gemini";
    }
  }

  if (!report) {
    const key = inferScenarioKey(req);
    report =
      (key ? getMockReport(key) : null) ||
      buildFallbackMarkdown(order, eligibility, damage, fraud, best, status);
    reportSource = aiStatus.mode === "mock_forced" ? "mock_forced" : "mock_fallback";
  }

  return {
    status,
    recommendation: {
      action: best.action,
      options,
      confidence,
      report,
      reportSource,
    },
  };
}
