import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuthApi } from "../auth/service.ts";
import { noStore, requireControl, requireSession, sendError } from "./auth-guard.ts";

const profileSchema = z.object({
  timezone: z.string().max(64).optional(),
  maxLink: z.string().trim().max(500).nullable().optional(),
});
const avatarSchema = z.object({ image: z.string().max(4 * 1024 * 1024) });

export function registerProfileRoutes(app: FastifyInstance, auth: AuthApi) {
  app.get("/api/profile", async (request, reply) => {
    const session = await requireSession(auth, request, reply);
    if (!session) return;
    return noStore(reply).send({ user: session.ctx.user });
  });

  app.post("/api/profile", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const session = await requireSession(auth, request, reply, true);
    if (!session) return;
    const parsed = profileSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте данные профиля." });
    try {
      const maxLink = parsed.data.maxLink === undefined
        ? undefined
        : parsed.data.maxLink === "" ? null : parsed.data.maxLink;
      const user = await auth.updateProfile(session.ctx, {
        timezone: parsed.data.timezone,
        maxLink,
      });
      return noStore(reply).send({ user });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/profile/avatar", { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const session = await requireSession(auth, request, reply, true);
    if (!session) return;
    const parsed = avatarSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Выберите PNG или JPEG до 2 МБ." });
    try {
      const user = await auth.saveAvatar(session.ctx, parsed.data.image);
      return noStore(reply).send({ user });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete<{ Querystring: { v?: string } }>("/api/profile/avatar", async (request, reply) => {
    if (!requireControl(request, reply)) return;
    const session = await requireSession(auth, request, reply, true);
    if (!session) return;
    try {
      const user = await auth.deleteAvatar(session.ctx, request.query.v);
      return noStore(reply).send({ user });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/profile/avatar", async (request, reply) => {
    const session = await requireSession(auth, request, reply);
    if (!session) return;
    try {
      const avatar = await auth.readAvatar(session.ctx);
      if (!avatar) return reply.code(404).send();
      return noStore(reply).header("Content-Type", avatar.type).send(avatar.bytes);
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
