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
DamageType = Literal["none", "crack", "dent", "scratch", "water", "burn", "other"]
FraudCode = Literal[
    "DUPLICATE_IMAGE",
    "DUPLICATE_SERIAL",
    "HIGH_RETURN_RATE",
    "QUICK_RETURN_HIGH_VALUE",
    "CLAIM_PHOTO_MISMATCH",
    "INVOICE_PRODUCT_MISMATCH",
    "INVOICE_MISMATCH",
    "SHARED_ADDRESS_CLUSTER",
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
    totalAmount: Optional[float] = None
    currency: str = "INR"
    purchaseDate: Optional[str] = None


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


class ReturnRequest(BaseModel):
    orderId: Optional[str] = None
    customerId: str = Field(default="")
    reason: ReturnReason
    description: str = Field(..., min_length=5, max_length=1500)
    imageDataUrls: list[str] = Field(..., min_length=1, max_length=5)
    invoiceNumber: Optional[str] = None
    invoiceDataUrl: Optional[str] = None
    invoiceFileName: Optional[str] = None
    demoScenario: Optional[Literal["A", "B", "C", "D", "E"]] = None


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
    summary: str
    source: Literal["gemini", "mock_fallback", "mock_forced"]


class FraudFlag(BaseModel):
    code: FraudCode
    weight: int
    detail: str


class MatchedImageInfo(BaseModel):
    matchedOrderId: str
    hammingDistance: int


class FraudResult(BaseModel):
    riskScore: int = Field(..., ge=0, le=100)
    level: Literal["low", "medium", "high"]
    flags: list[FraudFlag]
    matchedImageInfo: Optional[MatchedImageInfo] = None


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


class StaffDecision(BaseModel):
    status: Literal["staff_approved", "staff_overridden", "held"]
    action: Optional[Action] = None
    note: Optional[str] = None
    decidedBy: str
    decidedAt: str


class StageTiming(BaseModel):
    stage: Literal["invoice", "intake", "eligibility", "damage", "fraud", "decision"]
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
    fraud: FraudResult
    recommendation: Recommendation
    status: CaseStatus
    imageHashes: list[str]
    staffDecision: Optional[StaffDecision] = None
    timings: list[StageTiming]
    synthetic: Optional[bool] = None


class SessionUser(BaseModel):
    id: str
    email: str
    name: str
    role: UserRole
    customerId: Optional[str] = None
    title: Optional[str] = None


class LoginPayload(BaseModel):
    email: str
    password: str
    role: UserRole


class DecisionPatchPayload(BaseModel):
    decision: Literal["approve", "override", "escalate"]
    overrideAction: Optional[Action] = None
    note: Optional[str] = Field(default=None, max_length=500)
    decidedBy: Optional[str] = Field(default=None, max_length=80)


class InvoiceVerifyPayload(BaseModel):
    orderId: Optional[str] = None
    invoiceNumber: Optional[str] = None
    invoiceDataUrl: str = Field(..., min_length=10)
    invoiceFileName: Optional[str] = None
