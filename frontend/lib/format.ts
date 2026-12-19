import type { Action, CaseStatus, Eligibility, ReturnReason } from "@backend/types";

export function formatCurrency(amount: number, currency: string = "INR"): string {
  const isInr = currency.toUpperCase() === "INR";
  return new Intl.NumberFormat(isInr ? "en-IN" : "en-US", {
    style: "currency",
    currency: isInr ? "INR" : "USD",
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function labelAction(action: Action): string {
  switch (action) {
    case "restock":
      return "Restock";
    case "refurbish_resell":
      return "Refurbish & Resell";
    case "repair":
      return "Repair";
    case "recycle":
      return "Recycle";
  }
}

export function labelStatus(status: CaseStatus): string {
  switch (status) {
    case "auto_approved":
      return "Auto-approved";
    case "needs_review":
      return "Needs review";
    case "held":
      return "Held";
    case "rejected":
      return "Rejected";
    case "staff_approved":
      return "Approved";
    case "staff_overridden":
      return "Overridden";
  }
}

export function labelEligibility(verdict: Eligibility): string {
  switch (verdict) {
    case "eligible":
      return "Eligible";
    case "not_eligible":
      return "Not eligible";
    case "needs_review":
      return "Needs review";
  }
}

export function labelReason(reason: ReturnReason): string {
  switch (reason) {
    case "damaged":
      return "Damaged in transit / arrival";
    case "defective":
      return "Defective hardware";
    case "wrong_item":
      return "Wrong item received";
    case "changed_mind":
      return "Changed mind";
    case "warranty":
      return "Warranty claim";
  }
}
