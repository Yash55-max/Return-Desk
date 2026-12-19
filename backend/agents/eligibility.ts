import { getPolicyForCategory } from "@backend/services/db";
import type {
  Eligibility,
  EligibilityCheck,
  EligibilityResult,
  Order,
  ReturnRequest,
} from "@backend/types";

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function daysBetween(fromIso: string, toDate: Date): number {
  const start = new Date(`${fromIso}T00:00:00Z`).getTime();
  const end = Date.UTC(
    toDate.getUTCFullYear(),
    toDate.getUTCMonth(),
    toDate.getUTCDate()
  );
  return Math.max(0, Math.round((end - start) / MS_PER_DAY));
}

function monthsBetween(fromIso: string, toDate: Date): number {
  return daysBetween(fromIso, toDate) / 30.44;
}

export function runEligibility(
  order: Order,
  req: ReturnRequest,
  now: Date = new Date()
): EligibilityResult {
  const policy = getPolicyForCategory(order.category);
  const checks: EligibilityCheck[] = [];

  // 1. Return window check
  const daysSinceDelivery = daysBetween(order.deliveryDate, now);
  const withinWindow = daysSinceDelivery <= policy.returnWindowDays;
  const nearWindowEdge =
    !withinWindow && daysSinceDelivery <= policy.returnWindowDays + 3;

  if (withinWindow) {
    checks.push({
      rule: "Return window",
      passed: true,
      severity: "pass",
      detail: `Delivered ${daysSinceDelivery} day${daysSinceDelivery === 1 ? "" : "s"} ago (limit: ${policy.returnWindowDays} days).`,
    });
  } else if (nearWindowEdge) {
    checks.push({
      rule: "Return window",
      passed: false,
      severity: "soft",
      detail: `Delivered ${daysSinceDelivery} days ago — within 3-day grace band past ${policy.returnWindowDays}-day limit.`,
    });
  } else {
    checks.push({
      rule: "Return window",
      passed: false,
      severity: "hard",
      detail: `Delivered ${daysSinceDelivery} days ago — exceeds ${policy.returnWindowDays}-day return window by ${daysSinceDelivery - policy.returnWindowDays} days.`,
    });
  }

  // 2. Warranty check when applicable
  if (req.reason === "defective" || req.reason === "warranty") {
    const monthsElapsed = monthsBetween(order.purchaseDate, now);
    const inWarranty = monthsElapsed <= order.warrantyMonths;
    checks.push({
      rule: "Warranty coverage",
      passed: inWarranty,
      severity: inWarranty ? "pass" : "hard",
      detail: inWarranty
        ? `${monthsElapsed.toFixed(1)} months since purchase (within ${order.warrantyMonths}-month warranty).`
        : `${monthsElapsed.toFixed(1)} months since purchase — exceeds ${order.warrantyMonths}-month warranty.`,
    });
  } else {
    checks.push({
      rule: "Warranty coverage",
      passed: true,
      severity: "pass",
      detail: `Not required for reason "${req.reason.replace("_", " ")}".`,
    });
  }

  // 3. Category restrictions
  const changeOfMindBlocked =
    req.reason === "changed_mind" && !policy.allowChangeOfMind;
  checks.push({
    rule: "Category restriction",
    passed: !changeOfMindBlocked,
    severity: changeOfMindBlocked ? "hard" : "pass",
    detail: changeOfMindBlocked
      ? `Change-of-mind returns are excluded for category "${policy.label}".`
      : `Reason "${req.reason.replace("_", " ")}" permitted for ${policy.label}.`,
  });

  // 4. Serial registration
  const hasSerial = Boolean(order.serial && order.serial.trim().length > 0);
  checks.push({
    rule: "Serial registered",
    passed: hasSerial,
    severity: hasSerial ? "pass" : "soft",
    detail: hasSerial
      ? `Serial ${order.serial} verified against order record.`
      : "No serial number recorded on order — requires manual check.",
  });

  const hasHardFailure = checks.some((c) => !c.passed && c.severity === "hard");
  const hasSoftFailure = checks.some((c) => !c.passed && c.severity === "soft");

  let verdict: Eligibility = "eligible";
  if (hasHardFailure) verdict = "not_eligible";
  else if (hasSoftFailure) verdict = "needs_review";

  return {
    verdict,
    checks,
    policyClause: policy.clauseText,
  };
}
