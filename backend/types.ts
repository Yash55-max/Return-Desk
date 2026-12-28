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

export type ChannelSource = "own_store" | "flipkart" | "shopsy";

export interface ChannelSyncInfo {
  channel: ChannelSource;
  externalReturnId?: string | null;
  mode: "fixture" | "live";
  lastAction?: string | null;
  status: "pending" | "synced" | "failed";
  endpoint?: string | null;
  detail?: string | null;
  syncedAt?: string | null;
}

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
  expectedWeightGrams?: number | null;
  channel?: ChannelSource;
  retailerId?: string | null;
  retailerEmail?: string | null;
  storeName?: string | null;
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
  subtotal?: number | null;
  gstAmount?: number | null;
  gstRate?: number | null;
  totalAmount?: number | null;
  purchaseDate?: string | null;
  pdfProducer?: string | null;
  pdfCreator?: string | null;
  pdfCreatedAt?: string | null;
  pdfModifiedAt?: string | null;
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
  tamperFlags?: string[];
}

export interface ReturnRequest {
  orderId: string;
  customerId: string;
  reason: ReturnReason;
  description: string;
  imageDataUrls: string[];
  videoDataUrls?: string[];
  invoiceNumber?: string;
  invoiceDataUrl?: string;
  invoiceFileName?: string;
  packageWeightGrams?: number | null;
  channel?: ChannelSource;
  externalReturnId?: string | null;
  demoScenario?: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";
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
  productPresentInPhoto?: boolean;
  boxLooksEmpty?: boolean;
  detectedSerial?: string | null;
  summary: string;
  source: "gemini" | "mock_fallback" | "mock_forced";
}

export interface VideoAnalysisResult {
  videosAnalyzed: number;
  productPresent: boolean;
  unboxingContinuous: boolean;
  matchesClaim: boolean;
  productMatchesInvoice: boolean;
  damageVisible: boolean;
  detectedProduct?: string | null;
  detectedSerial?: string | null;
  aiGeneratedSuspected: boolean;
  aiGeneratedConfidence: number; // 0-1
  aiArtifacts: string[];
  tamperingIndicators: string[];
  fraudRisk: "low" | "medium" | "high";
  summary: string;
  source: "gemini" | "mock_fallback" | "mock_forced";
}

export interface FraudFlag {
  code:
    | "DUPLICATE_IMAGE"
    | "DUPLICATE_SERIAL"
    | "DUPLICATE_ORDER_CLAIM"
    | "HIGH_RETURN_RATE"
    | "QUICK_RETURN_HIGH_VALUE"
    | "CLAIM_PHOTO_MISMATCH"
    | "INVOICE_PRODUCT_MISMATCH"
    | "INVOICE_MISMATCH"
    | "INVOICE_TAMPERED"
    | "EMPTY_BOX_DETECTED"
    | "SERIAL_PHOTO_MISMATCH"
    | "WARRANTY_ABUSE"
    | "SHARED_ADDRESS_CLUSTER"
    | "VIDEO_AI_GENERATED"
    | "VIDEO_TAMPERED_OR_CUT"
    | "VIDEO_CLAIM_MISMATCH";
  weight: number;
  detail: string;
}

export interface AnomalyFeature {
  feature: string;
  label: string;
  value: number;
  zScore: number;
  direction: "high" | "low" | "normal";
}

export interface AnomalyResult {
  score: number; // 0-100
  isAnomaly: boolean;
  model: string;
  topFeatures: AnomalyFeature[];
}

export interface FraudResult {
  riskScore: number; // 0-100
  level: "low" | "medium" | "high";
  flags: FraudFlag[];
  matchedImageInfo?: {
    matchedOrderId: string;
    hammingDistance: number;
    matchedCustomerId?: string | null;
    crossAccount?: boolean;
  };
  anomaly?: AnomalyResult | null;
}

export interface EditLockInfo {
  resourceId: string;
  lockedById: string;
  lockedByName: string;
  lockedByEmail: string;
  operation: string;
  lockedAt: string;
  expiresAt: string;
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
  status: "staff_approved" | "staff_overridden" | "held" | "rejected";
  action?: Action;
  note?: string;
  decidedBy: string;
  decidedAt: string;
}

export interface StageTiming {
  stage: "invoice" | "intake" | "eligibility" | "damage" | "video" | "fraud" | "decision";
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
  videoAnalysis?: VideoAnalysisResult | null;
  fraud: FraudResult;
  recommendation: Recommendation;
  status: CaseStatus;
  imageHashes: string[];
  staffDecision?: StaffDecision;
  timings: StageTiming[];
  synthetic?: boolean;
  channel?: ChannelSource;
  externalReturnId?: string | null;
  channelSync?: ChannelSyncInfo | null;
  retailerId?: string | null;
  retailerEmail?: string | null;
  storeName?: string | null;
}

export interface DemoScenario {
  key: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";
  title: string;
  shortLabel: string;
  tag: string;
  expectedOutcome: string;
  request: Omit<ReturnRequest, "imageDataUrls"> & { imagePaths: string[] };
}
