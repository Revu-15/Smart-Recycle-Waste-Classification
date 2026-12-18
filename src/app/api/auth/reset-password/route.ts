import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/password";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    await ensureDatabaseTables();

    const body = await request.json().catch(() => ({}));
    const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    if (!cleanEmail || !cleanEmail.includes("@")) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    if (newPassword.length < 6) {
      return NextResponse.json({ error: "New password must be at least 6 characters long." }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      return NextResponse.json(
        { error: "No account found with this email address. Please create an account first." },
        { status: 404 }
      );
    }

    const updatedUser = await prisma.user.update({
      where: { email: cleanEmail },
      data: { password: hashPassword(newPassword) },
    });

    return NextResponse.json({
      success: true,
      message: "Your password has been reset successfully. You can now sign in.",
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
      },
    });
  } catch (error) {
    console.error("[auth/reset-password] error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to reset password." },
      { status: 500 }
    );
  }
}
