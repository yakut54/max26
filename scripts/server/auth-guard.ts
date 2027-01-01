import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuthApi, AuthContext } from "../auth/service.ts";
import { sessionTokenFromHeaders } from "../auth/cookies.ts";
import { AuthError } from "../auth/errors.ts";
import { safeEqual } from "../auth/token.ts";
import { validControlRequest } from "./config.ts";

export function requireControl(request: FastifyRequest, reply: FastifyReply) {
  if (validControlRequest(request.headers)) return true;
  void reply.code(403).send({ error: "Проверьте запрос." });
  return false;
}

export async function requireSession(
  auth: AuthApi,
  request: FastifyRequest,
  reply: FastifyReply,
  csrf = false,
): Promise<{ ctx: AuthContext; token: string } | null> {
  const token = sessionTokenFromHeaders(request.headers);
  const ctx = await auth.resolveSession(token).catch(() => null);
  if (!ctx) {
    void reply.code(401).send({ error: "Требуется вход." });
    return null;
  }
  if (csrf) {
    const value = String(request.headers["x-csrf-token"] ?? "");
    if (!safeEqual(value, ctx.csrfSecret)) {
      void reply.code(403).send({ error: "Проверьте запрос." });
      return null;
    }
  }
  return { ctx, token };
}

export function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof AuthError) {
    void reply.code(error.status).send({ error: error.message });
    return;
  }
  void reply.code(503).send({ error: "Сервис временно недоступен." });
}

export function noStore(reply: FastifyReply) {
  return reply.header("Cache-Control", "no-store");
}
