import { NextResponse } from "next/server";
import { hashPassword, verifyPassword } from "@/lib/password";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    await ensureDatabaseTables();

    const body = await request.json().catch(() => ({}));
    const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const accountType = typeof body.accountType === "string" ? body.accountType.trim() : "";
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    if (!cleanEmail) {
      return NextResponse.json({ error: "User email is required." }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const updateData: { name?: string; accountType?: string; password?: string } = {};
    if (name) updateData.name = name;
    if (accountType) updateData.accountType = accountType;

    if (newPassword) {
      if (!currentPassword) {
        return NextResponse.json(
          { error: "Please enter your current password to set a new password." },
          { status: 400 }
        );
      }
      if (newPassword.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters long." },
          { status: 400 }
        );
      }
      if (!verifyPassword(currentPassword, user.password)) {
        return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
      }
      updateData.password = hashPassword(newPassword);
    }

    const updatedUser = await prisma.user.update({
      where: { email: cleanEmail },
      data: updateData,
    });

    return NextResponse.json({
      success: true,
      message: newPassword ? "Profile and password updated successfully!" : "Profile updated successfully!",
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        accountType: updatedUser.accountType,
        createdAt: updatedUser.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("[auth/update-profile] error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update profile." },
      { status: 500 }
    );
  }
}
