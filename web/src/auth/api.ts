export type AuthUser = {
  id: string;
  email: string;
  login: string;
  workspace: string;
  timezone: string;
  maxLink: string | null;
  avatarPath: string | null;
  confirmed: boolean;
  createdAt: string;
};

export type SessionData = { user: AuthUser; csrfToken: string };

let csrfToken = "";

export function setCsrfToken(value: string) {
  csrfToken = value;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("X-Max26-Control", "1");
  if (method !== "GET" && method !== "HEAD") {
    if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  }
  return fetch(input, { ...init, headers, credentials: "same-origin" });
}

export async function errorMessage(response: Response, fallback: string) {
  try {
    const data = await response.json() as { error?: unknown };
    if (typeof data.error === "string" && data.error) return data.error;
  } catch {
    // Non-JSON server error.
  }
  return fallback;
}

export async function loadSession(): Promise<SessionData | null> {
  const response = await fetch("/api/auth/session", { credentials: "same-origin" });
  if (!response.ok) return null;
  const data = await response.json() as SessionData;
  setCsrfToken(data.csrfToken);
  return data;
}

export async function logoutSession() {
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => null);
  setCsrfToken("");
}
