import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { clearSessionCookie, sessionCookie } from "../auth/cookies.ts";
import type { AuthApi } from "../auth/service.ts";
import { noStore, requireControl, requireSession, sendError } from "./auth-guard.ts";

const email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/);
const login = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,31}$/);
const registerSchema = z.object({
  email,
  login,
  password: z.string().max(256),
  timezone: z.string().max(64).default("Asia/Novosibirsk"),
});
const loginSchema = z.object({
  identity: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().max(256),
  remember: z.boolean().optional().default(true),
});
const tokenSchema = z.object({ token: z.string().min(1).max(200) });
const forgotSchema = z.object({ email });
const resetSchema = z.object({ token: z.string().min(1).max(200), password: z.string().max(256) });

export function registerAuthRoutes(app: FastifyInstance, auth: AuthApi) {
  app.post("/api/auth/register", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте почту, логин и пароль." });
    try {
      await auth.register(parsed.data);
      return reply.code(201).send({ status: "confirmation_sent" });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/auth/confirm", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const parsed = tokenSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Ссылка недействительна." });
    try {
      await auth.confirm(parsed.data.token);
      return reply.code(200).send({ ok: true });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/auth/login", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте логин и пароль." });
    try {
      const result = await auth.login({
        identity: parsed.data.identity,
        password: parsed.data.password,
        ip: request.ip,
        userAgent: request.headers["user-agent"],
        remember: parsed.data.remember,
      });
      return noStore(reply).header("Set-Cookie", sessionCookie(result.token, process.env, result.remember))
        .send({ user: result.context.user, csrfToken: result.context.csrfSecret });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/auth/logout", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const session = await requireSession(auth, request, reply, true);
    if (!session) return;
    try {
      await auth.logout(session.token);
      return noStore(reply).header("Set-Cookie", clearSessionCookie()).code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/auth/session", async (request, reply) => {
    const session = await requireSession(auth, request, reply);
    if (!session) return;
    return noStore(reply).send({ user: session.ctx.user, csrfToken: session.ctx.csrfSecret });
  });

  app.post("/api/auth/forgot", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const parsed = forgotSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте адрес почты." });
    try {
      await auth.forgot(parsed.data.email);
    } catch {
      // The public response stays the same for any address and any delivery state.
    }
    return reply.code(200).send({ status: "sent" });
  });

  app.post("/api/auth/reset", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const parsed = resetSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте пароль." });
    try {
      await auth.reset(parsed.data.token, parsed.data.password);
      return reply.code(200).send({ ok: true });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
