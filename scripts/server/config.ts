export function allowedOrigins() {
  const origins = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // Invalid APP_URL is ignored; requests from it are rejected.
    }
  }
  if (process.env.NODE_ENV !== "production") origins.add("http://127.0.0.1:8787");
  return origins;
}

export function trustedProxies(): string[] | false {
  const value = process.env.TRUST_PROXY?.trim();
  if (!value) return false;
  const list = value.split(",").map((item) => item.trim()).filter(Boolean);
  return list.length ? list : false;
}

export function listenOptions() {
  return {
    host: process.env.HOST?.trim() || "127.0.0.1",
    port: Number(process.env.PORT ?? 8787),
  };
}

// The public address must send the CSRF header and an allowed Origin.
// Local development on 127.0.0.1:8787 uses the same rule with its own origin.
export function validControlRequest(headers: Record<string, string | string[] | undefined>) {
  const origin = typeof headers.origin === "string" ? headers.origin : "";
  return headers["x-max26-control"] === "1" && allowedOrigins().has(origin);
}
