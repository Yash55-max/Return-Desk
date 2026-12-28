from __future__ import annotations
from typing import Literal, Optional
from pydantic import BaseModel, Field

Eligibility = Literal["eligible", "not_eligible", "needs_review"]
Action = Literal["restock", "refurbish_resell", "repair", "recycle"]
ReturnReason = Literal["damaged", "defective", "wrong_item", "changed_mind", "warranty"]
CaseStatus = Literal[
    "auto_approved",
    "needs_review",
    "held",
    "rejected",
    "staff_approved",
    "staff_overridden",
]
UserRole = Literal["customer", "retailer"]
ChannelSource = Literal["own_store", "flipkart", "shopsy"]
DamageType = Literal["none", "crack", "dent", "scratch", "water", "burn", "other"]
FraudCode = Literal[
    "DUPLICATE_IMAGE",
    "DUPLICATE_SERIAL",
    "DUPLICATE_ORDER_CLAIM",
    "HIGH_RETURN_RATE",
    "QUICK_RETURN_HIGH_VALUE",
    "CLAIM_PHOTO_MISMATCH",
    "INVOICE_PRODUCT_MISMATCH",
    "INVOICE_MISMATCH",
    "INVOICE_TAMPERED",
    "EMPTY_BOX_DETECTED",
    "SERIAL_PHOTO_MISMATCH",
    "WARRANTY_ABUSE",
    "SHARED_ADDRESS_CLUSTER",
    "VIDEO_AI_GENERATED",
    "VIDEO_TAMPERED_OR_CUT",
    "VIDEO_CLAIM_MISMATCH",
]


class Order(BaseModel):
    id: str
    customerId: str
    customerName: str
    customerEmail: str
    addressId: str
    deviceId: str
    product: str
    category: Literal["phones", "watches", "audio", "tablets", "hygiene", "accessories"]
    price: float
    currency: str = "INR"
    purchaseDate: str
    deliveryDate: str
    serial: str
    warrantyMonths: int
    invoiceNumber: str
    expectedParts: list[str]
    totalOrdersByCustomer: int = 1
    expectedWeightGrams: Optional[float] = None
    channel: ChannelSource = "own_store"
    retailerId: Optional[str] = None
    retailerEmail: Optional[str] = None
    storeName: Optional[str] = None


class PolicyReference(BaseModel):
    title: str
    source: str
    url: str


ResolutionMode = Literal["replacement_only", "return_or_replacement", "refund_if_oos"]


class PolicyRule(BaseModel):
    category: Literal["phones", "watches", "audio", "tablets", "hygiene", "accessories"]
    label: str
    returnWindowDays: int
    allowChangeOfMind: bool
    requiresOriginalParts: bool
    clauseText: str
    restockFeePercent: float
    amazonWindowDays: Optional[int] = None
    flipkartWindowDays: Optional[int] = None
    damageReportWindowHours: Optional[int] = None
    requiresServiceCenterCheck: bool = False
    requiresDeviceReset: bool = False
    openBoxDeliveryEligible: bool = False
    resolutionMode: ResolutionMode = "return_or_replacement"
    statutoryBasis: str = ""
    sourceKeys: list[str] = Field(default_factory=list)


class HistoryReturn(BaseModel):
    id: str
    orderId: str
    customerId: str
    addressId: str
    deviceId: str
    serial: str
    date: str
    product: str
    imageHashes: list[str]
    reason: str


class ExtractedInvoiceData(BaseModel):
    invoiceNumber: Optional[str] = None
    orderId: Optional[str] = None
    customerName: Optional[str] = None
    serial: Optional[str] = None
    product: Optional[str] = None
    subtotal: Optional[float] = None
    gstAmount: Optional[float] = None
    gstRate: Optional[float] = None
    totalAmount: Optional[float] = None
    currency: str = "INR"
    purchaseDate: Optional[str] = None
    pdfProducer: Optional[str] = None
    pdfCreator: Optional[str] = None
    pdfCreatedAt: Optional[str] = None
    pdfModifiedAt: Optional[str] = None


class InvoiceFieldCheck(BaseModel):
    field: str
    label: str
    expected: str
    extracted: Optional[str] = None
    matched: bool
    required: bool = True


class InvoiceVerificationResult(BaseModel):
    verified: bool
    source: Literal["gemini", "pdf_text", "mock_fallback"]
    fileName: Optional[str] = None
    summary: str
    extracted: ExtractedInvoiceData
    checks: list[InvoiceFieldCheck]
    tamperFlags: list[str] = Field(default_factory=list)


class ReturnRequest(BaseModel):
    orderId: Optional[str] = None
    customerId: str = Field(default="")
    reason: ReturnReason
    description: str = Field(..., min_length=5, max_length=1500)
    imageDataUrls: list[str] = Field(..., min_length=1, max_length=5)
    videoDataUrls: list[str] = Field(default_factory=list, max_length=2)
    invoiceNumber: Optional[str] = None
    invoiceDataUrl: Optional[str] = None
    invoiceFileName: Optional[str] = None
    packageWeightGrams: Optional[float] = None
    channel: ChannelSource = "own_store"
    externalReturnId: Optional[str] = None
    demoScenario: Optional[Literal["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]] = None


class EligibilityCheck(BaseModel):
    rule: str
    passed: bool
    severity: Literal["pass", "soft", "hard"]
    detail: str
    source: Optional[str] = None


class EligibilityResult(BaseModel):
    verdict: Eligibility
    checks: list[EligibilityCheck]
    policyClause: str
    resolutionMode: ResolutionMode = "return_or_replacement"
    statutoryProtectionApplied: bool = False
    grievanceAckHours: int = 48
    grievanceResolveDays: int = 30
    policySources: list[PolicyReference] = Field(default_factory=list)


class DamageResult(BaseModel):
    damageType: DamageType
    severity: int = Field(..., ge=0, le=10)
    missingParts: list[str]
    descriptionMatchesImage: bool
    detectedProduct: Optional[str] = None
    productMatchesInvoice: bool = True
    productPresentInPhoto: bool = True
    boxLooksEmpty: bool = False
    detectedSerial: Optional[str] = None
    summary: str
    source: Literal["gemini", "mock_fallback", "mock_forced"]


class VideoAnalysisResult(BaseModel):
    videosAnalyzed: int = 0
    productPresent: bool = True
    unboxingContinuous: bool = True
    matchesClaim: bool = True
    productMatchesInvoice: bool = True
    damageVisible: bool = False
    detectedProduct: Optional[str] = None
    detectedSerial: Optional[str] = None
    aiGeneratedSuspected: bool = False
    aiGeneratedConfidence: float = Field(default=0.0, ge=0.0, le=1.0)
    aiArtifacts: list[str] = Field(default_factory=list)
    tamperingIndicators: list[str] = Field(default_factory=list)
    fraudRisk: Literal["low", "medium", "high"] = "low"
    summary: str
    source: Literal["gemini", "mock_fallback", "mock_forced"]


class FraudFlag(BaseModel):
    code: FraudCode
    weight: int
    detail: str


class MatchedImageInfo(BaseModel):
    matchedOrderId: str
    hammingDistance: int
    matchedCustomerId: Optional[str] = None
    crossAccount: bool = False


class AnomalyFeature(BaseModel):
    feature: str
    label: str
    value: float
    zScore: float
    direction: Literal["high", "low", "normal"]


class AnomalyResult(BaseModel):
    score: int = Field(..., ge=0, le=100)
    isAnomaly: bool
    model: str = "IsolationForest"
    topFeatures: list[AnomalyFeature] = Field(default_factory=list)


class FraudResult(BaseModel):
    riskScore: int = Field(..., ge=0, le=100)
    level: Literal["low", "medium", "high"]
    flags: list[FraudFlag]
    matchedImageInfo: Optional[MatchedImageInfo] = None
    anomaly: Optional[AnomalyResult] = None


class RecoveryOption(BaseModel):
    action: Action
    netValue: float
    expectedResale: float
    processingCost: float
    note: str


class Recommendation(BaseModel):
    action: Action
    options: list[RecoveryOption]
    confidence: float
    report: str
    reportSource: Literal["gemini", "mock_fallback", "mock_forced"]


class ChannelSyncInfo(BaseModel):
    channel: ChannelSource
    externalReturnId: Optional[str] = None
    mode: Literal["fixture", "live"] = "fixture"
    lastAction: Optional[str] = None
    status: Literal["pending", "synced", "failed"] = "synced"
    endpoint: Optional[str] = None
    detail: Optional[str] = None
    syncedAt: Optional[str] = None


class StaffDecision(BaseModel):
    status: Literal["staff_approved", "staff_overridden", "held", "rejected"]
    action: Optional[Action] = None
    note: Optional[str] = None
    decidedBy: str
    decidedAt: str


class StageTiming(BaseModel):
    stage: Literal["invoice", "intake", "eligibility", "damage", "video", "fraud", "decision"]
    label: str
    durationMs: int
    outcome: str


class ReturnCase(BaseModel):
    id: str
    createdAt: str
    request: ReturnRequest
    order: Optional[Order] = None
    invoiceVerification: Optional[InvoiceVerificationResult] = None
    eligibility: EligibilityResult
    damage: DamageResult
    videoAnalysis: Optional[VideoAnalysisResult] = None
    fraud: FraudResult
    recommendation: Recommendation
    status: CaseStatus
    imageHashes: list[str]
    staffDecision: Optional[StaffDecision] = None
    timings: list[StageTiming]
    synthetic: Optional[bool] = None
    channel: ChannelSource = "own_store"
    externalReturnId: Optional[str] = None
    channelSync: Optional[ChannelSyncInfo] = None
    retailerId: Optional[str] = None
    retailerEmail: Optional[str] = None
    storeName: Optional[str] = None


class SessionUser(BaseModel):
    id: str
    email: str
    name: str
    role: UserRole
    isSuperAdmin: bool = False
    customerId: Optional[str] = None
    title: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    businessName: Optional[str] = None
    gstin: Optional[str] = None
    storeAddress: Optional[str] = None
    supportEmail: Optional[str] = None


class LoginPayload(BaseModel):
    email: str
    password: str
    role: UserRole


class CustomerRegisterPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    phone: str = Field(..., min_length=7, max_length=20)
    address: str = Field(..., min_length=5, max_length=240)
    city: str = Field(..., min_length=2, max_length=80)
    state: str = Field(..., min_length=2, max_length=80)
    pincode: str = Field(..., min_length=4, max_length=12)


class RetailerRegisterPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    phone: str = Field(..., min_length=7, max_length=20)
    businessName: str = Field(..., min_length=2, max_length=120)
    title: str = Field(..., min_length=2, max_length=80)
    gstin: Optional[str] = Field(default=None, max_length=20)
    storeAddress: str = Field(..., min_length=5, max_length=240)
    city: str = Field(..., min_length=2, max_length=80)
    state: str = Field(..., min_length=2, max_length=80)
    pincode: str = Field(..., min_length=4, max_length=12)
    supportEmail: Optional[str] = Field(default=None, max_length=150)


class EditLockInfo(BaseModel):
    resourceId: str
    lockedById: str
    lockedByName: str
    lockedByEmail: str
    operation: str = "editing_case"
    lockedAt: str
    expiresAt: str


class LockAcquirePayload(BaseModel):
    operation: str = Field(default="editing_case", max_length=80)


class DecisionPatchPayload(BaseModel):
    decision: Literal["approve", "reject", "override", "escalate"]
    overrideAction: Optional[Action] = None
    note: Optional[str] = Field(default=None, max_length=500)
    decidedBy: Optional[str] = Field(default=None, max_length=80)


class NotificationsReadPayload(BaseModel):
    ids: Optional[list[str]] = None


class InvoiceVerifyPayload(BaseModel):
    orderId: Optional[str] = None
    invoiceNumber: Optional[str] = None
    invoiceDataUrl: str = Field(..., min_length=10)
    invoiceFileName: Optional[str] = None
