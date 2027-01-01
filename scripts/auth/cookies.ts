export const sessionCookieName = "__Host-max26_session";
export const sessionTtlSeconds = 7 * 24 * 60 * 60;

export function parseCookies(header: string | string[] | undefined) {
  const result: Record<string, string> = {};
  const value = Array.isArray(header) ? header.join("; ") : header ?? "";
  for (const part of value.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!name || result[name] !== undefined) continue;
    try {
      result[name] = decodeURIComponent(raw);
    } catch {
      result[name] = raw;
    }
  }
  return result;
}

export function sessionTokenFromHeaders(headers: Record<string, string | string[] | undefined>) {
  return parseCookies(headers.cookie)[sessionCookieName] ?? "";
}

function secureCookies(env: NodeJS.ProcessEnv = process.env) {
  return env.COOKIE_SECURE?.trim() !== "false";
}

export function sessionCookie(token: string, env: NodeJS.ProcessEnv = process.env, remember = true) {
  const secure = secureCookies(env) ? "; Secure" : "";
  const maxAge = remember ? "; Max-Age=" + sessionTtlSeconds : "";
  return sessionCookieName + "=" + encodeURIComponent(token)
    + "; Path=/; HttpOnly; SameSite=Lax" + maxAge + secure;
}

export function clearSessionCookie(env: NodeJS.ProcessEnv = process.env) {
  const secure = secureCookies(env) ? "; Secure" : "";
  return sessionCookieName + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + secure;
}
