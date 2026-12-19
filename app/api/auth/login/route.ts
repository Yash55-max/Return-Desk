import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authenticateUser,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from "@backend/services/auth";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  role: z.enum(["customer", "retailer"]),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.parse(body);
    const user = authenticateUser(parsed.email, parsed.password, parsed.role);

    if (!user) {
      return NextResponse.json(
        {
          error:
            parsed.role === "customer"
              ? "Invalid customer credentials. Use a customer account to sign in here."
              : "Invalid retailer credentials. Use a staff operations account to sign in here.",
        },
        { status: 401 }
      );
    }

    const token = createSessionToken(user);
    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
    return res;
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid login request" },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Sign-in failed" }, { status: 500 });
  }
}
