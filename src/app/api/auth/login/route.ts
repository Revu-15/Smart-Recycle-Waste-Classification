import { NextResponse } from "next/server";
import {
  attachVaultCookie,
  findOrRestoreUser,
  isUsingEphemeralDatabase,
  upsertVaultAccounts,
} from "@/lib/auth-vault";
import { verifyPassword } from "@/lib/password";
import { ensureDatabaseTables } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    await ensureDatabaseTables();

    const body = await request.json().catch(() => ({}));
    const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!cleanEmail || !password) {
      return NextResponse.json({ error: "Please enter your email and password." }, { status: 400 });
    }

    const { user, vaultAccounts } = await findOrRestoreUser(request, cleanEmail);
    if (!user) {
      const hint = isUsingEphemeralDatabase()
        ? "No saved account found in this browser or active server instance. If you signed up earlier on another browser/incognito window or before the latest update, create your account here once (your browser will remember it across server restarts)."
        : "No account found with this email. Please create an account to get started.";
      return NextResponse.json({ error: hint, code: "ACCOUNT_NOT_FOUND" }, { status: 401 });
    }

    if (!verifyPassword(password, user.password)) {
      return NextResponse.json({ error: "Incorrect password. Please try again or reset your password." }, { status: 401 });
    }

    const createdAtIso = user.createdAt.toISOString();
    const updatedVault = upsertVaultAccounts(vaultAccounts, {
      id: user.id,
      name: user.name,
      email: user.email,
      password: user.password,
      accountType: user.accountType,
      createdAt: createdAtIso,
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        accountType: user.accountType,
        createdAt: createdAtIso,
      },
    });
    return attachVaultCookie(response, updatedVault, request);
  } catch (error) {
    console.error("[auth/login] error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to sign in." },
      { status: 500 }
    );
  }
}
