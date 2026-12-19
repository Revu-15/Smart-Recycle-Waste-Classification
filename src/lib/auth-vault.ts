import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const VAULT_COOKIE_NAME = "sr_account_vault";
const VAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const MAX_VAULT_ACCOUNTS = 10;

export interface VaultAccount {
  id: string;
  name: string;
  email: string;
  password: string;
  accountType: string;
  createdAt: string;
}

function getVaultSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.VERCEL_PROJECT_ID?.trim() ||
    "smartrecycle-account-vault-v1"
  );
}

function signPayload(encoded: string): string {
  return createHmac("sha256", getVaultSecret()).update(encoded).digest("base64url");
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (key) cookies[key] = value;
  }
  return cookies;
}

/** Read and verify HMAC-signed accounts stored in the browser cookie vault. */
export function readVaultAccounts(request: Request): VaultAccount[] {
  try {
    const cookies = parseCookieHeader(request.headers.get("cookie"));
    const token = cookies[VAULT_COOKIE_NAME];
    if (!token) return [];

    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0) return [];

    const encoded = token.slice(0, dotIndex);
    const sig = token.slice(dotIndex + 1);
    const expectedSig = signPayload(encoded);

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
      return [];
    }

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VaultAccount =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.email === "string" &&
        typeof item.password === "string" &&
        typeof item.name === "string"
    );
  } catch {
    return [];
  }
}

/** Upsert an account record into the vault list (bounded to recent accounts). */
export function upsertVaultAccounts(existing: VaultAccount[], account: VaultAccount): VaultAccount[] {
  const cleanEmail = account.email.trim().toLowerCase();
  const filtered = existing.filter((entry) => entry.email.trim().toLowerCase() !== cleanEmail);
  return [{ ...account, email: cleanEmail }, ...filtered].slice(0, MAX_VAULT_ACCOUNTS);
}

/** Attach the updated HMAC-signed account vault cookie onto a NextResponse. */
export function attachVaultCookie(
  response: NextResponse,
  accounts: VaultAccount[],
  request?: Request
): NextResponse {
  const encoded = Buffer.from(JSON.stringify(accounts), "utf8").toString("base64url");
  const sig = signPayload(encoded);
  const value = `${encoded}.${sig}`;
  const forwardedProto = request?.headers.get("x-forwarded-proto")?.toLowerCase();
  const isSecure = Boolean(
    process.env.VERCEL || forwardedProto === "https" || request?.url.startsWith("https://")
  );

  response.cookies.set(VAULT_COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: VAULT_MAX_AGE_SECONDS,
    secure: isSecure,
  });
  return response;
}

/** Check if the database user exists, or re-hydrate them from the signed cookie vault after cold starts. */
export async function findOrRestoreUser(request: Request, cleanEmail: string) {
  let user = await prisma.user.findUnique({ where: { email: cleanEmail } });
  const vaultAccounts = readVaultAccounts(request);

  if (!user) {
    const cached = vaultAccounts.find((entry) => entry.email.trim().toLowerCase() === cleanEmail);
    if (cached) {
      user = await prisma.user.upsert({
        where: { email: cleanEmail },
        update: {
          name: cached.name,
          password: cached.password,
          accountType: cached.accountType || "Household Recycler",
        },
        create: {
          id: cached.id,
          name: cached.name,
          email: cleanEmail,
          password: cached.password,
          accountType: cached.accountType || "Household Recycler",
          createdAt: cached.createdAt ? new Date(cached.createdAt) : new Date(),
        },
      });
    }
  }

  return { user, vaultAccounts };
}

export function isUsingEphemeralDatabase(): boolean {
  const raw = process.env.DATABASE_URL?.trim();
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  return isServerless && (!raw || raw.startsWith("file:/tmp") || raw === "file:./dev.db");
}
