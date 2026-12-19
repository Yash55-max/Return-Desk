export type Eligibility = "eligible" | "not_eligible" | "needs_review";
export type Action = "restock" | "refurbish_resell" | "repair" | "recycle";
export type ReturnReason =
  | "damaged"
  | "defective"
  | "wrong_item"
  | "changed_mind"
  | "warranty";

export type CaseStatus =
  | "auto_approved"
  | "needs_review"
  | "held"
  | "rejected"
  | "staff_approved"
  | "staff_overridden";

export interface Order {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  addressId: string;
  deviceId: string;
  product: string;
  category: "phones" | "watches" | "audio" | "tablets" | "hygiene" | "accessories";
  price: number;
  currency?: string;
  purchaseDate: string; // YYYY-MM-DD
  deliveryDate: string; // YYYY-MM-DD
  serial: string;
  warrantyMonths: number;
  invoiceNumber: string;
  expectedParts: string[];
  totalOrdersByCustomer: number;
}

export type ResolutionMode =
  | "replacement_only"
  | "return_or_replacement"
  | "refund_if_oos";

export interface PolicyReference {
  title: string;
  source: string;
  url: string;
}

export interface PolicyRule {
  category: Order["category"];
  label: string;
  returnWindowDays: number;
  allowChangeOfMind: boolean;
  requiresOriginalParts: boolean;
  clauseText: string;
  restockFeePercent: number;
  amazonWindowDays?: number | null;
  flipkartWindowDays?: number | null;
  damageReportWindowHours?: number | null;
  requiresServiceCenterCheck?: boolean;
  requiresDeviceReset?: boolean;
  openBoxDeliveryEligible?: boolean;
  resolutionMode?: ResolutionMode;
  statutoryBasis?: string;
  sourceKeys?: string[];
}

export interface HistoryReturn {
  id: string;
  orderId: string;
  customerId: string;
  addressId: string;
  deviceId: string;
  serial: string;
  date: string; // YYYY-MM-DD
  product: string;
  imageHashes: string[];
  reason: string;
}

export interface ExtractedInvoiceData {
  invoiceNumber?: string | null;
  orderId?: string | null;
  customerName?: string | null;
  serial?: string | null;
  product?: string | null;
  totalAmount?: number | null;
  purchaseDate?: string | null;
}

export interface InvoiceFieldCheck {
  field: string;
  label: string;
  expected: string;
  extracted?: string | null;
  matched: boolean;
  required: boolean;
}

export interface InvoiceVerificationResult {
  verified: boolean;
  source: "gemini" | "pdf_text" | "mock_fallback";
  fileName?: string | null;
  summary: string;
  extracted: ExtractedInvoiceData;
  checks: InvoiceFieldCheck[];
}

export interface ReturnRequest {
  orderId: string;
  customerId: string;
  reason: ReturnReason;
  description: string;
  imageDataUrls: string[];
  invoiceNumber?: string;
  invoiceDataUrl?: string;
  invoiceFileName?: string;
  demoScenario?: "A" | "B" | "C" | "D" | "E";
}

export interface EligibilityCheck {
  rule: string;
  passed: boolean;
  severity: "pass" | "soft" | "hard";
  detail: string;
  source?: string | null;
}

export interface EligibilityResult {
  verdict: Eligibility;
  checks: EligibilityCheck[];
  policyClause: string;
  resolutionMode?: ResolutionMode;
  statutoryProtectionApplied?: boolean;
  grievanceAckHours?: number;
  grievanceResolveDays?: number;
  policySources?: PolicyReference[];
}

export interface DamageResult {
  damageType: "none" | "crack" | "dent" | "scratch" | "water" | "burn" | "other";
  severity: number; // 0-10
  missingParts: string[];
  descriptionMatchesImage: boolean;
  detectedProduct?: string | null;
  productMatchesInvoice?: boolean;
  summary: string;
  source: "gemini" | "mock_fallback" | "mock_forced";
}

export interface FraudFlag {
  code:
    | "DUPLICATE_IMAGE"
    | "DUPLICATE_SERIAL"
    | "HIGH_RETURN_RATE"
    | "QUICK_RETURN_HIGH_VALUE"
    | "CLAIM_PHOTO_MISMATCH"
    | "INVOICE_PRODUCT_MISMATCH"
    | "INVOICE_MISMATCH"
    | "SHARED_ADDRESS_CLUSTER";
  weight: number;
  detail: string;
}

export interface FraudResult {
  riskScore: number; // 0-100
  level: "low" | "medium" | "high";
  flags: FraudFlag[];
  matchedImageInfo?: {
    matchedOrderId: string;
    hammingDistance: number;
  };
}

export interface RecoveryOption {
  action: Action;
  netValue: number;
  expectedResale: number;
  processingCost: number;
  note: string;
}

export interface Recommendation {
  action: Action;
  options: RecoveryOption[];
  confidence: number; // 0-1
  report: string;
  reportSource: "gemini" | "mock_fallback" | "mock_forced";
}

export interface StaffDecision {
  status: "staff_approved" | "staff_overridden" | "held";
  action?: Action;
  note?: string;
  decidedBy: string;
  decidedAt: string;
}

export interface StageTiming {
  stage: "invoice" | "intake" | "eligibility" | "damage" | "fraud" | "decision";
  label: string;
  durationMs: number;
  outcome: string;
}

export interface ReturnCase {
  id: string;
  createdAt: string;
  request: ReturnRequest;
  order?: Order;
  invoiceVerification?: InvoiceVerificationResult | null;
  eligibility: EligibilityResult;
  damage: DamageResult;
  fraud: FraudResult;
  recommendation: Recommendation;
  status: CaseStatus;
  imageHashes: string[];
  staffDecision?: StaffDecision;
  timings: StageTiming[];
  synthetic?: boolean;
}

export interface DemoScenario {
  key: "A" | "B" | "C" | "D" | "E";
  title: string;
  shortLabel: string;
  tag: string;
  expectedOutcome: string;
  request: Omit<ReturnRequest, "imageDataUrls"> & { imagePaths: string[] };
}
