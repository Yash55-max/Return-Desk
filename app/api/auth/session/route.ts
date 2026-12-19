import { NextResponse } from "next/server";
import { getSessionUser } from "@backend/services/auth";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json({ user });
}
