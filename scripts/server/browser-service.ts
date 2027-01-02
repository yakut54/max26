import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../db/catalog.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "../db/workspace.ts";
import { connectAccount, resumeAccount } from "./account-service.ts";
import { accountBinding } from "../db/account-binding.ts";
import { safeEqual } from "../auth/token.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { apply, type Operation } from "../admin.ts";
import { maxBanners } from "../admin/banners.ts";
import { runPause } from "../pause.ts";
import { lookup } from "../post-link.ts";
import { snapshot, workerSocketOnline } from "../history.ts";

const port = Number(process.env.BROWSER_SERVICE_PORT ?? 8788);
const token = process.env.BROWSER_TOKEN ?? "";
const production = process.env.NODE_ENV === "production";
const dedicated = currentWorkspace() !== LEGACY_WORKSPACE;
if ((production || dedicated) && token.length < 16) throw Error("BROWSER_TOKEN is required");

const refSchema = z.string().regex(/^[a-f0-9]{64}$/);
const versionSchema = z.string().regex(/^[a-f0-9]{64}$/);
const pauseSchema = z.object({
  action: z.enum(["pause", "resume"]),
  scope: z.string().regex(/^(all|[1-9]\d*)$/),
});

function authorized(header: string | undefined) {
  if (!token && !production) return true;
  return safeEqual(header ?? "", "Bearer " + token);
}

export function buildBrowserService() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
      redact: { paths: ["req.headers.authorization"], censor: "[redacted]" },
    },
    bodyLimit: maxBanners * 7 * 1024 * 1024 + 1024 * 1024,
    genReqId: () => randomUUID(),
  });

  app.addHook("onRequest", async (request, reply) => {
    if (!authorized(request.headers.authorization)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    if (!dedicated) return;
    if (request.headers["x-max26-workspace"] !== currentWorkspace()) return reply.code(403).send();
    if (request.url === "/account" || request.url === "/health") return;
    const account = await accountBinding();
    if (!account?.bound || account.bound !== account.link) return reply.code(403).send();
  });

  app.post("/account", async (request, reply) => {
    if (!dedicated) return reply.code(404).send();
    const parsed = z.strictObject({ link: z.string().regex(/^https:\/\/max\.ru\/u\/[\w-]+$/) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send();
    return reply.header("Cache-Control", "no-store").send(await connectAccount(parsed.data.link));
  });

  app.get("/health", async () => {
    const database = await db.query("SELECT 1").then(() => true, () => false);
    const worker = await workerSocketOnline();
    return { ok: database, database, worker };
  });

  app.get("/snapshot", async () => snapshot(workerSocketOnline));

  app.post("/admin", async (request, reply) => {
    const body = request.body;
    if (typeof body !== "object" || body === null) return reply.code(400).send({ error: "Bad request" });
    try {
      const preview = await apply(body as Operation);
      return { ok: true, preview };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return reply.send({
        error: /^[А-ЯЁ]/.test(message) ? message : "Проверьте данные и подключение к MAX",
      });
    }
  });

  app.post("/pause", async (request, reply) => {
    const parsed = pauseSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Bad request" });
    const scope = parsed.data.scope === "all" ? "all" : Number(parsed.data.scope);
    try {
      await runPause(parsed.data.action, scope);
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "Rejected" });
    }
  });

  app.post("/worker/resume", async () => {
    const child = (await import("node:child_process")).spawn(
      process.execPath, ["scripts/worker.ts", "--resume"], { cwd: "/app", detached: true, stdio: "ignore" },
    );
    child.unref();
    return { ok: true };
  });

  app.get("/link/:ref", async (request, reply) => {
    const parsed = refSchema.safeParse((request.params as { ref?: string }).ref);
    if (!parsed.success) return reply.code(400).send({ error: "Bad request" });
    try {
      return { url: (await lookup(parsed.data)) ?? null };
    } catch {
      return { url: null };
    }
  });

  app.get("/image/:version", async (request, reply) => {
    const parsed = versionSchema.safeParse((request.params as { version?: string }).version);
    if (!parsed.success) return reply.code(400).send({ error: "Bad request" });
    try {
      const result = await db.query<{ mime: string; image: Buffer }>(
        "SELECT mime,image FROM max26_material WHERE workspace=$1 AND version=$2 AND image IS NOT NULL",
        [currentWorkspace(), parsed.data]);
      const post = result.rows[0];
      if (!post) return reply.code(404).send();
      return reply.type(post.mime).send(post.image);
    } catch (error) {
      await logEvent({scope:"system",level:"error",stage:"Загрузка баннера",message:errorLabel(error)});
      return reply.code(503).send({ error: "Database unavailable" });
    }
  });

  return app;
}

if (import.meta.main) {
  const app = buildBrowserService();
  const stop = () => app.close().finally(() => db.end());
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  await app.listen({ host: "0.0.0.0", port });
  if (dedicated) await resumeAccount();
}
