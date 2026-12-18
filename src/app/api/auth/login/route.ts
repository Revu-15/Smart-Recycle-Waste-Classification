import { NextResponse } from "next/server";
import { verifyPassword } from "@/lib/password";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    await ensureDatabaseTables();

    const body = await request.json().catch(() => ({}));
    const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!cleanEmail || !password) {
      return NextResponse.json({ error: "Please enter your email and password." }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user || !verifyPassword(password, user.password)) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        accountType: user.accountType,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("[auth/login] error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to sign in." },
      { status: 500 }
    );
  }
}
