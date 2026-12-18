const authKeyPattern = /auth|token|session|user/i;
export const authStorageKey = "smartrecycle-authenticated";
export const userStorageKey = "smartrecycle-user-profile";

export interface UserProfile {
  id?: string;
  name: string;
  email: string;
  accountType?: string;
  role?: string;
  joinedDate?: string;
}

type Router = { replace: (href: string) => void };

export function subscribeToAuth(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onChange);
  window.addEventListener("smartrecycle-auth-change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("smartrecycle-auth-change", onChange);
  };
}

function notifyAuthChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("smartrecycle-auth-change"));
  }
}

export function isAuthenticated(): boolean {
  return typeof window !== "undefined" && window.localStorage.getItem(authStorageKey) === "true";
}

let cachedRawUser: string | null | undefined;
let cachedParsedUser: UserProfile | null = null;

export function getCurrentUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(userStorageKey);
    if (raw === cachedRawUser) return cachedParsedUser;
    cachedRawUser = raw;
    if (!raw) {
      cachedParsedUser = null;
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (parsed && typeof parsed.email === "string" && typeof parsed.name === "string") {
      cachedParsedUser = {
        id: parsed.id,
        name: parsed.name,
        email: parsed.email,
        accountType: parsed.accountType || "Household Recycler",
        role: parsed.role || `${parsed.accountType || "Household Recycler"} — Member`,
        joinedDate: parsed.joinedDate,
      };
      return cachedParsedUser;
    }
  } catch {
    cachedParsedUser = null;
    return null;
  }
  cachedParsedUser = null;
  return null;
}

export function setCurrentUser(user: UserProfile): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(userStorageKey, JSON.stringify(user));
  window.localStorage.setItem(authStorageKey, "true");
  notifyAuthChange();
}

export function setAuthenticated(user?: UserProfile): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(authStorageKey, "true");
  if (user) {
    window.localStorage.setItem(userStorageKey, JSON.stringify(user));
  }
  notifyAuthChange();
}

export function logout(router: Router): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(authStorageKey);
    window.localStorage.removeItem(userStorageKey);
    for (const key of Object.keys(window.localStorage)) {
      if (authKeyPattern.test(key)) window.localStorage.removeItem(key);
    }

    for (const key of Object.keys(window.sessionStorage)) {
      if (authKeyPattern.test(key)) window.sessionStorage.removeItem(key);
    }

    for (const cookie of document.cookie.split(";")) {
      const name = cookie.split("=", 1)[0]?.trim();
      if (name && authKeyPattern.test(name)) {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }
    }
    notifyAuthChange();
  }

  router.replace("/login");
}
