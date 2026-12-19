import { runDamageInspection } from "@backend/agents/damage";
import { runDecision } from "@backend/agents/decision";
import { runEligibility } from "@backend/agents/eligibility";
import { runFraudDetection } from "@backend/agents/fraud";
import { runIntake } from "@backend/agents/intake";
import { allocateCaseId, saveCase } from "@backend/services/db";
import type { ReturnCase, StageTiming } from "@backend/types";

export async function runPipeline(rawRequest: unknown): Promise<ReturnCase> {
  const timings: StageTiming[] = [];

  // Stage 1: Intake (zod validate + order lookup + invoice check + perceptual dHash)
  const t0 = Date.now();
  const { request, order, imageHashes, invoiceMismatch } = await runIntake(rawRequest);
  timings.push({
    stage: "intake",
    label: "Intake & dHash",
    durationMs: Date.now() - t0,
    outcome: invoiceMismatch
      ? `${order.id} · invoice mismatch`
      : `${order.id} verified`,
  });

  // Stage 2 & 3: Eligibility (pure rules) + Damage inspection (Gemini vision) in parallel
  const t1 = Date.now();
  const eligibility = runEligibility(order, request);
  timings.push({
    stage: "eligibility",
    label: "Policy Rules",
    durationMs: Date.now() - t1,
    outcome: `${eligibility.verdict.replace("_", " ")} (${eligibility.checks.filter((c) => c.passed).length}/${eligibility.checks.length})`,
  });

  const t2 = Date.now();
  const damage = await runDamageInspection(request, order);
  timings.push({
    stage: "damage",
    label: "Vision Inspection",
    durationMs: Date.now() - t2,
    outcome: `${damage.damageType} · sev ${damage.severity}/10`,
  });

  // Stage 4: Fraud Detection (weighted rules + dHash Hamming distance)
  const t3 = Date.now();
  const fraud = runFraudDetection(request, order, damage, imageHashes, invoiceMismatch);
  timings.push({
    stage: "fraud",
    label: "Fraud Scoring",
    durationMs: Date.now() - t3,
    outcome: `${fraud.level} · ${fraud.riskScore}/100`,
  });

  // Stage 5: Decision & Staff Report
  const t4 = Date.now();
  const { recommendation, status } = await runDecision(
    request,
    order,
    eligibility,
    damage,
    fraud
  );
  timings.push({
    stage: "decision",
    label: "Recovery & Report",
    durationMs: Date.now() - t4,
    outcome: `${recommendation.action.replace("_", " ")} · $${recommendation.options[0].netValue.toFixed(0)}`,
  });

  const returnCase: ReturnCase = {
    id: allocateCaseId(),
    createdAt: new Date().toISOString(),
    request,
    order,
    eligibility,
    damage,
    fraud,
    recommendation,
    status,
    imageHashes,
    timings,
  };

  return saveCase(returnCase);
}
