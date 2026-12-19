import historyData from "@backend/data/history.json";
import mockResponses from "@backend/data/mock-responses.json";
import ordersData from "@backend/data/orders.json";
import policiesData from "@backend/data/policies.json";
import type {
  CaseStatus,
  DamageResult,
  HistoryReturn,
  Order,
  PolicyRule,
  ReturnCase,
  StaffDecision,
} from "@backend/types";

const orders = ordersData as Order[];
const policies = policiesData as PolicyRule[];
const initialHistory = historyData as HistoryReturn[];

interface StoreState {
  cases: ReturnCase[];
  history: HistoryReturn[];
  nextSeq: number;
}

const globalForStore = globalThis as unknown as {
  __smartReturnsStore?: StoreState;
};

function createSeedCases(): ReturnCase[] {
  return [
    {
      id: "RET-2041",
      createdAt: "2026-12-19T04:12:00.000Z",
      synthetic: true,
      request: {
        orderId: "ORD-1041",
        customerId: "CUST-201",
        reason: "damaged",
        description: "Screen cracked after unboxing corner drop during transit. SIM pin missing from box.",
        imageDataUrls: ["/demo/phone-cracked.png"],
        invoiceNumber: "INV-2026-4101",
        demoScenario: "A",
      },
      order: orders[0],
      eligibility: {
        verdict: "eligible",
        checks: [
          { rule: "Return window", passed: true, severity: "pass", detail: "Delivered 8 days ago (limit: 30 days)." },
          { rule: "Warranty coverage", passed: true, severity: "pass", detail: "Not required for reason \"damaged\"." },
          { rule: "Category restriction", passed: true, severity: "pass", detail: "Reason \"damaged\" permitted for Smartphones & Mobile Devices." },
          { rule: "Serial registered", passed: true, severity: "pass", detail: "Serial SN-APX9-88412 verified against order record." },
        ],
        policyClause: policies[0].clauseText,
      },
      damage: {
        damageType: "crack",
        severity: 6,
        missingParts: ["SIM ejector pin"],
        descriptionMatchesImage: true,
        summary: "Spiderweb fracture across front glass display; chassis intact, screen assembly replacement required.",
        source: "mock_fallback",
      },
      fraud: { riskScore: 0, level: "low", flags: [] },
      recommendation: {
        action: "repair",
        options: [
          { action: "repair", expectedResale: 495.38, processingCost: 155.84, netValue: 339.54, note: "Parts replacement restores certified refurbished value." },
          { action: "refurbish_resell", expectedResale: 399.5, processingCost: 142, netValue: 257.5, note: "Secondary-grade resale yields less than optimal path." },
          { action: "recycle", expectedResale: 79.9, processingCost: 10, netValue: 69.9, note: "Salvage value only — retain as fallback if unit fails QA." },
          { action: "restock", expectedResale: 119.85, processingCost: 95, netValue: 24.85, note: "Unsuitable as A-stock due to visible wear or damage." },
        ],
        confidence: 0.93,
        report: mockResponses.reports.A,
        reportSource: "mock_fallback",
      },
      status: "auto_approved",
      imageHashes: ["87193870c1e3650f"],
      timings: [
        { stage: "intake", label: "Intake & dHash", durationMs: 84, outcome: "ORD-1041 verified" },
        { stage: "eligibility", label: "Policy Rules", durationMs: 11, outcome: "Eligible (4/4)" },
        { stage: "damage", label: "Vision Inspection", durationMs: 920, outcome: "Crack · sev 6/10" },
        { stage: "fraud", label: "Fraud Scoring", durationMs: 28, outcome: "Low · 0/100" },
        { stage: "decision", label: "Recovery & Report", durationMs: 540, outcome: "Repair · $339.54" },
      ],
    },
    {
      id: "RET-2042",
      createdAt: "2026-12-19T05:04:00.000Z",
      synthetic: true,
      request: {
        orderId: "ORD-1042",
        customerId: "CUST-202",
        reason: "damaged",
        description: "Display arrived shattered right after delivery today.",
        imageDataUrls: ["/demo/phone-cracked-dup.png"],
        invoiceNumber: "INV-2026-9988",
        demoScenario: "B",
      },
      order: orders[1],
      eligibility: {
        verdict: "eligible",
        checks: [
          { rule: "Return window", passed: true, severity: "pass", detail: "Delivered 0 days ago (limit: 30 days)." },
          { rule: "Warranty coverage", passed: true, severity: "pass", detail: "Not required for reason \"damaged\"." },
          { rule: "Category restriction", passed: true, severity: "pass", detail: "Reason \"damaged\" permitted for Smartphones & Mobile Devices." },
          { rule: "Serial registered", passed: true, severity: "pass", detail: "Serial SN-APX9-92104 verified against order record." },
        ],
        policyClause: policies[0].clauseText,
      },
      damage: {
        damageType: "crack",
        severity: 6,
        missingParts: [],
        descriptionMatchesImage: true,
        summary: "Spiderweb crack visible across front display; photo closely matches previously filed smartphone claim.",
        source: "mock_fallback",
      },
      fraud: {
        riskScore: 95,
        level: "high",
        matchedImageInfo: { matchedOrderId: "ORD-1041", hammingDistance: 3 },
        flags: [
          { code: "DUPLICATE_IMAGE", weight: 40, detail: "Perceptual dHash matched prior claim on ORD-1041 (Hamming distance 3 <= 5)." },
          { code: "INVOICE_MISMATCH", weight: 30, detail: "Submitted invoice \"INV-2026-9988\" does not match order invoice \"INV-2026-4102\"." },
          { code: "SHARED_ADDRESS_CLUSTER", weight: 15, detail: "Address/device cluster (ADDR-881) linked across 4 distinct accounts with returns." },
          { code: "QUICK_RETURN_HIGH_VALUE", weight: 10, detail: "High-value item ($849 > $500) claimed within 24 hours of delivery (2026-12-19)." },
        ],
      },
      recommendation: {
        action: "repair",
        options: [
          { action: "repair", expectedResale: 526.38, processingCost: 153.84, netValue: 372.54, note: "Parts replacement restores certified refurbished value." },
          { action: "refurbish_resell", expectedResale: 424.5, processingCost: 128, netValue: 296.5, note: "Secondary-grade resale yields less than optimal path." },
          { action: "recycle", expectedResale: 84.9, processingCost: 10, netValue: 74.9, note: "Salvage value only — retain as fallback if unit fails QA." },
          { action: "restock", expectedResale: 127.35, processingCost: 83, netValue: 44.35, note: "Unsuitable as A-stock due to visible wear or damage." },
        ],
        confidence: 0.91,
        report: mockResponses.reports.B,
        reportSource: "mock_fallback",
      },
      status: "held",
      imageHashes: ["07193870c1c3652f"],
      timings: [
        { stage: "intake", label: "Intake & dHash", durationMs: 92, outcome: "Invoice mismatch flagged" },
        { stage: "eligibility", label: "Policy Rules", durationMs: 9, outcome: "Eligible (4/4)" },
        { stage: "damage", label: "Vision Inspection", durationMs: 880, outcome: "Crack · sev 6/10" },
        { stage: "fraud", label: "Fraud Scoring", durationMs: 31, outcome: "High · 95/100" },
        { stage: "decision", label: "Recovery & Report", durationMs: 610, outcome: "Held for review" },
      ],
    },
    {
      id: "RET-2043",
      createdAt: "2026-12-19T05:32:00.000Z",
      synthetic: true,
      request: {
        orderId: "ORD-1043",
        customerId: "CUST-203",
        reason: "changed_mind",
        description: "Decided to switch to a different brand, headphones barely used.",
        imageDataUrls: ["/demo/headphones-box.png"],
        invoiceNumber: "INV-2026-4103",
        demoScenario: "C",
      },
      order: orders[2],
      eligibility: {
        verdict: "not_eligible",
        checks: [
          { rule: "Return window", passed: false, severity: "hard", detail: "Delivered 45 days ago — exceeds 30-day return window by 15 days." },
          { rule: "Warranty coverage", passed: true, severity: "pass", detail: "Not required for reason \"changed mind\"." },
          { rule: "Category restriction", passed: true, severity: "pass", detail: "Reason \"changed mind\" permitted for Audio & Headphones." },
          { rule: "Serial registered", passed: true, severity: "pass", detail: "Serial SN-SONQ-44108 verified against order record." },
        ],
        policyClause: policies[1].clauseText,
      },
      damage: {
        damageType: "none",
        severity: 0,
        missingParts: [],
        descriptionMatchesImage: true,
        summary: "Headphones and open box appear clean and intact with no visible structural damage.",
        source: "mock_fallback",
      },
      fraud: { riskScore: 0, level: "low", flags: [] },
      recommendation: {
        action: "restock",
        options: [
          { action: "restock", expectedResale: 284.05, processingCost: 26, netValue: 258.05, note: "Resalable open-box condition; minimal inspection cost." },
          { action: "refurbish_resell", expectedResale: 254.15, processingCost: 56, netValue: 198.15, note: "Secondary-grade resale yields less than optimal path." },
          { action: "repair", expectedResale: 203.32, processingCost: 59.86, netValue: 143.46, note: "Unnecessary bench repair for minor cosmetic condition." },
          { action: "recycle", expectedResale: 29.9, processingCost: 10, netValue: 19.9, note: "Salvage value only — retain as fallback if unit fails QA." },
        ],
        confidence: 0.93,
        report: mockResponses.reports.C,
        reportSource: "mock_fallback",
      },
      status: "rejected",
      imageHashes: ["0d0d0e27e6f4e7ce"],
      timings: [
        { stage: "intake", label: "Intake & dHash", durationMs: 79, outcome: "ORD-1043 verified" },
        { stage: "eligibility", label: "Policy Rules", durationMs: 8, outcome: "Ineligible · day 45" },
        { stage: "damage", label: "Vision Inspection", durationMs: 760, outcome: "None · sev 0/10" },
        { stage: "fraud", label: "Fraud Scoring", durationMs: 22, outcome: "Low · 0/100" },
        { stage: "decision", label: "Recovery & Report", durationMs: 490, outcome: "Rejected · policy" },
      ],
    },
  ];
}

function getStore(): StoreState {
  if (!globalForStore.__smartReturnsStore) {
    globalForStore.__smartReturnsStore = {
      cases: createSeedCases(),
      history: [...initialHistory],
      nextSeq: 2044,
    };
  }
  return globalForStore.__smartReturnsStore;
}

export function listOrders(): Order[] {
  return orders;
}

export function findOrderById(orderId: string): Order | undefined {
  return orders.find((o) => o.id.toUpperCase() === orderId.trim().toUpperCase());
}

export function getPolicyForCategory(category: Order["category"]): PolicyRule {
  return policies.find((p) => p.category === category) || policies[0];
}

export function getHistory(): HistoryReturn[] {
  return getStore().history;
}

export function listCases(): ReturnCase[] {
  return [...getStore().cases].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getCaseById(id: string): ReturnCase | undefined {
  return getStore().cases.find((c) => c.id === id);
}

export function allocateCaseId(): string {
  const store = getStore();
  const id = `RET-${store.nextSeq}`;
  store.nextSeq += 1;
  return id;
}

export function saveCase(returnCase: ReturnCase): ReturnCase {
  const store = getStore();
  store.cases.unshift(returnCase);
  return returnCase;
}

export function updateCaseDecision(
  id: string,
  patch: {
    status: CaseStatus;
    staffDecision: StaffDecision;
    overrideAction?: ReturnCase["recommendation"]["action"];
  }
): ReturnCase | null {
  const store = getStore();
  const idx = store.cases.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const existing = store.cases[idx];
  const updated: ReturnCase = {
    ...existing,
    status: patch.status,
    staffDecision: patch.staffDecision,
    recommendation: patch.overrideAction
      ? { ...existing.recommendation, action: patch.overrideAction }
      : existing.recommendation,
  };
  store.cases[idx] = updated;
  return updated;
}

export function getMockDamage(
  key: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "default"
): Omit<DamageResult, "source"> {
  const map = mockResponses.damage as Record<string, Omit<DamageResult, "source">>;
  return map[key] || map.default;
}

export function getMockReport(
  key: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J"
): string | null {
  const map = mockResponses.reports as Record<string, string>;
  return map[key] || null;
}
