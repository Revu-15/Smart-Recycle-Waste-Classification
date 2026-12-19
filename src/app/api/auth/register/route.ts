import { NextResponse } from "next/server";
import { attachVaultCookie, findOrRestoreUser, upsertVaultAccounts } from "@/lib/auth-vault";
import { hashPassword } from "@/lib/password";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  try {
    await ensureDatabaseTables();

    const body = await request.json().catch(() => ({}));
    const cleanName = typeof body.name === "string" ? body.name.trim() : "";
    const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const accountType =
      typeof body.accountType === "string" && body.accountType.trim()
        ? body.accountType.trim()
        : "Household Recycler";

    if (!cleanName) {
      return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
    }
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "Password must be at least 6 characters long." }, { status: 400 });
    }

    const { user: existingUser, vaultAccounts } = await findOrRestoreUser(request, cleanEmail);
    if (existingUser) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in." },
        { status: 409 }
      );
    }

    const user = await prisma.user.create({
      data: {
        name: cleanName,
        email: cleanEmail,
        password: hashPassword(password),
        accountType,
      },
    });

    const createdAtIso = user.createdAt.toISOString();
    const updatedVault = upsertVaultAccounts(vaultAccounts, {
      id: user.id,
      name: user.name,
      email: user.email,
      password: user.password,
      accountType: user.accountType,
      createdAt: createdAtIso,
    });

    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          accountType: user.accountType,
          createdAt: createdAtIso,
        },
      },
      { status: 201 }
    );
    return attachVaultCookie(response, updatedVault, request);
  } catch (error) {
    console.error("[auth/register] error:", error);
    const errorStr = String(error);
    if (errorStr.includes("P2002") || errorStr.includes("UNIQUE constraint")) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in or reset your password." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create account." },
      { status: 500 }
    );
  }
}
