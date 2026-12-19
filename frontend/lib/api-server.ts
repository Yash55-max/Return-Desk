import { cookies } from "next/headers";
import type {
  CustomerNotification,
  CustomerReturnSummary,
  SessionUser,
} from "@backend/services/auth";
import type { Order, ReturnCase } from "@backend/types";

const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8000";

async function cookieHeader(): Promise<string> {
  const store = await cookies();
  return store
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

async function fetchBackend<T>(path: string): Promise<{ status: number; data: T | null }> {
  const hdr = await cookieHeader();
  const res = await fetch(`${BACKEND_URL}${path}`, {
    headers: hdr ? { Cookie: hdr } : {},
    cache: "no-store",
  });
  if (!res.ok) {
    return { status: res.status, data: null };
  }
  return { status: res.status, data: (await res.json()) as T };
}

export async function getServerSession(): Promise<SessionUser | null> {
  const { data } = await fetchBackend<{ user: SessionUser | null }>("/api/auth/session");
  return data?.user || null;
}

export async function getServerOrders(): Promise<Order[]> {
  const { data } = await fetchBackend<{ orders: Order[] }>("/api/status");
  return data?.orders || [];
}

export async function getServerCustomerReturns(): Promise<CustomerReturnSummary[]> {
  const { data } = await fetchBackend<{ cases: CustomerReturnSummary[] }>("/api/returns");
  return data?.cases || [];
}

export async function getServerRetailerCases(): Promise<ReturnCase[]> {
  const { data } = await fetchBackend<{ cases: ReturnCase[] }>("/api/returns");
  return data?.cases || [];
}

export async function getServerCaseById(id: string): Promise<ReturnCase | null> {
  const { data } = await fetchBackend<ReturnCase>(`/api/returns/${encodeURIComponent(id)}`);
  return data;
}

export async function getServerCustomerNotifications(): Promise<CustomerNotification[]> {
  const { data } = await fetchBackend<{ notifications: CustomerNotification[]; unreadCount: number }>(
    "/api/notifications"
  );
  return data?.notifications || [];
}
