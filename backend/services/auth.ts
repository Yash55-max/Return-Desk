import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { ReturnCase } from "@backend/types";

export type UserRole = "customer" | "retailer";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isSuperAdmin?: boolean;
  customerId?: string;
  title?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  businessName?: string;
  gstin?: string;
  storeAddress?: string;
  supportEmail?: string;
}

interface DemoAccount extends SessionUser {
  password: string;
}

export const SESSION_COOKIE_NAME = "returndesk_session";

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    id: "usr-cust-201",
    email: "maya.chen@example.com",
    password: "customer123",
    name: "Maya Chen",
    role: "customer",
    customerId: "CUST-201",
  },
  {
    id: "usr-cust-202",
    email: "devon.b@example.com",
    password: "customer123",
    name: "Devon Brooks",
    role: "customer",
    customerId: "CUST-202",
  },
  {
    id: "usr-cust-203",
    email: "priya.nair@example.com",
    password: "customer123",
    name: "Priya Nair",
    role: "customer",
    customerId: "CUST-203",
  },
  {
    id: "usr-cust-204",
    email: "luis.ortega@example.com",
    password: "customer123",
    name: "Luis Ortega",
    role: "customer",
    customerId: "CUST-204",
  },
  {
    id: "usr-cust-205",
    email: "tyler.grant@example.com",
    password: "customer123",
    name: "Tyler Grant",
    role: "customer",
    customerId: "CUST-205",
  },
  {
    id: "usr-ret-00",
    email: "admin@returndesk.local",
    password: "admin123",
    name: "Ananya Rao",
    role: "retailer",
    title: "Super Admin · ReturnDesk Platform",
  },
  {
    id: "usr-ret-101",
    email: "retailer1@apexstore.in",
    password: "retailer123",
    name: "Vikram Mehta",
    role: "retailer",
    title: "Store Manager · Apex Electronics",
  },
  {
    id: "usr-ret-102",
    email: "retailer2@urbangadgets.in",
    password: "retailer123",
    name: "Sneha Kapoor",
    role: "retailer",
    title: "Store Manager · Urban Gadgets",
  },
  {
    id: "usr-ret-103",
    email: "retailer3@volttech.in",
    password: "retailer123",
    name: "Arjun Verma",
    role: "retailer",
    title: "Store Manager · VoltTech India",
  },
];

export function listPublicDemoAccounts(role: UserRole): Array<{
  email: string;
  name: string;
  hint: string;
  customerId?: string;
}> {
  if (role === "customer") {
    return [
      { email: "maya.chen@example.com", name: "Maya Chen", customerId: "CUST-201", hint: "Customer account" },
      { email: "devon.b@example.com", name: "Devon Brooks", customerId: "CUST-202", hint: "Customer account" },
      { email: "priya.nair@example.com", name: "Priya Nair", customerId: "CUST-203", hint: "Customer account" },
    ];
  }
  return [
    { email: "admin@returndesk.local", name: "Ananya Rao", hint: "Super Admin · All Stores" },
    { email: "retailer1@apexstore.in", name: "Vikram Mehta", hint: "Apex Electronics" },
    { email: "retailer2@urbangadgets.in", name: "Sneha Kapoor", hint: "Urban Gadgets" },
    { email: "retailer3@volttech.in", name: "Arjun Verma", hint: "VoltTech India" },
  ];
}

const globalForAuth = globalThis as unknown as { __rdSessionSecret?: string };

function getSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!globalForAuth.__rdSessionSecret) {
    globalForAuth.__rdSessionSecret = crypto.randomBytes(32).toString("hex");
  }
  return globalForAuth.__rdSessionSecret;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sign(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionToken(user: SessionUser): string {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12 hours
  const payload = Buffer.from(JSON.stringify({ user, exp })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot === -1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!safeEqual(sig, sign(payload))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      user: SessionUser;
      exp: number;
    };
    if (!parsed?.user?.id || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

export function authenticateUser(
  email: string,
  password: string,
  requiredRole: UserRole
): SessionUser | null {
  const normalized = email.trim().toLowerCase();
  const account = DEMO_ACCOUNTS.find((a) => a.email === normalized);
  if (!account) return null;
  if (account.role !== requiredRole) return null;
  if (!safeEqual(account.password, password)) return null;
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    customerId: account.customerId,
    title: account.title,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Customer-safe projection: strips internal fraud weights, dHash matches,
 * staff markdown reports, and resale recovery margins.
 */
export interface CustomerReturnSummary {
  id: string;
  createdAt: string;
  orderId: string;
  product: string;
  reason: ReturnCase["request"]["reason"];
  description: string;
  status: ReturnCase["status"];
  statusMessage: string;
  eligibilityVerdict: ReturnCase["eligibility"]["verdict"];
  policyClause: string;
  damageSummary: string;
  damageType: ReturnCase["damage"]["damageType"];
  severity: number;
  recommendedAction: ReturnCase["recommendation"]["action"];
  imageDataUrls: string[];
  timings: ReturnCase["timings"];
  eligibilityChecks: ReturnCase["eligibility"]["checks"];
  resolutionMode?: ReturnCase["eligibility"]["resolutionMode"];
  statutoryProtectionApplied?: boolean;
  grievanceAckHours?: number;
  grievanceResolveDays?: number;
  policySources?: ReturnCase["eligibility"]["policySources"];
  invoiceVerification?: ReturnCase["invoiceVerification"];
  staffNote?: string | null;
  staffDecidedAt?: string | null;
  storeName?: string | null;
  retailerEmail?: string | null;
  videoCount?: number;
  videoSummary?: string | null;
  videoRisk?: "low" | "medium" | "high" | null;
  videoAiSuspected?: boolean;
  videoSource?: "gemini" | "mock_fallback" | "mock_forced" | null;
}

export interface CustomerNotification {
  id: string;
  customerId: string;
  caseId: string | null;
  kind: "case_created" | "status_updated" | "invoice_blocked" | string;
  title: string;
  message: string;
  status: string | null;
  isRead: boolean;
  createdAt: string;
}

export function toCustomerSummary(c: ReturnCase): CustomerReturnSummary {
  let statusMessage = "Your return request has been received.";
  if (c.status === "auto_approved" || c.status === "staff_approved") {
    statusMessage = "Approved. Follow your prepaid return instructions to send the item back.";
  } else if (c.status === "needs_review") {
    statusMessage = "Under standard verification by our returns desk. We will update you shortly.";
  } else if (c.status === "held") {
    statusMessage = "On hold pending additional verification from our support team.";
  } else if (c.status === "rejected") {
    statusMessage = "Ineligible under the applicable return policy shown below.";
  } else if (c.status === "staff_overridden") {
    statusMessage = "Reviewed and updated by our returns specialist team.";
  }

  return {
    id: c.id,
    createdAt: c.createdAt,
    orderId: c.request.orderId,
    product: c.order?.product || c.request.orderId,
    reason: c.request.reason,
    description: c.request.description,
    status: c.status,
    statusMessage,
    eligibilityVerdict: c.eligibility.verdict,
    policyClause: c.eligibility.policyClause,
    damageSummary: c.damage.summary,
    damageType: c.damage.damageType,
    severity: c.damage.severity,
    recommendedAction: c.recommendation.action,
    imageDataUrls: c.request.imageDataUrls,
    timings: c.timings,
    eligibilityChecks: c.eligibility.checks,
  };
}
