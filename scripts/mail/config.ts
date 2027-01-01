import { z } from "zod";

const email = z.string().regex(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/);

export const smtpConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  user: z.string().optional(),
  password: z.string().optional(),
  tls: z.enum(["starttls", "tls", "none"]),
  from: email,
  appUrl: z.string().url(),
});

export type SmtpConfig = z.infer<typeof smtpConfigSchema>;

export function smtpConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  const port = Number(env.SMTP_PORT ?? 587);
  const tls = (env.SMTP_TLS?.trim() || (port === 465 ? "tls" : "starttls")) as SmtpConfig["tls"];
  if (env.NODE_ENV === "production" && tls === "none") {
    throw Error("SMTP_TLS=none is not allowed in production");
  }
  return smtpConfigSchema.parse({
    host: env.SMTP_HOST?.trim() ?? "",
    port,
    user: env.SMTP_USER?.trim() || undefined,
    password: env.SMTP_PASSWORD || undefined,
    tls,
    from: env.MAIL_FROM?.trim() ?? "",
    appUrl: (env.APP_URL?.trim() ?? "").replace(/\/+$/, ""),
  });
}

export function isSmtpConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.SMTP_HOST?.trim() && env.MAIL_FROM?.trim() && env.APP_URL?.trim());
}
