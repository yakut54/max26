import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { bannerVersions, maxBanners } from "../admin/banners.ts";
import { createAuth, type AuthApi } from "../auth/service.ts";
import { createBrowserClient, type BrowserApi } from "./browser-client.ts";
import { assetTypes, readAsset } from "./dashboard-assets.ts";
import { validControlRequest } from "./config.ts";
import { createFeed } from "./feed.ts";
import { registerAuthRoutes } from "./auth-routes.ts";
import { registerProfileRoutes } from "./profile-routes.ts";
import { requireSession } from "./auth-guard.ts";

const refSchema = z.string().regex(/^[a-f0-9]{64}$/);
const scopeSchema = z.string().regex(/^(all|[1-9]\d*)$/);
const operationSchema = z.looseObject({
  action: z.string().min(1).max(64),
  revision: z.number().int().min(0),
});
const healthSchema = z.object({ status: z.literal("ok") });
const readySchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  database: z.boolean(),
  worker: z.boolean(),
});
const adminBodyLimit = maxBanners * 7 * 1024 * 1024 + 1024 * 1024;

export function buildApp(options: {
  browser?: BrowserApi;
  auth?: AuthApi;
  startFeed?: boolean;
  logger?: boolean;
} = {}) {
  const browser = options.browser ?? createBrowserClient();
  const auth = options.auth ?? createAuth();
  const feed = createFeed(browser);
  const changing = { value: false };
  const app = Fastify({
    logger: options.logger === false ? false : {
      level: process.env.LOG_LEVEL ?? "info",
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie", "req.headers['x-max26-control']", "res.headers['set-cookie']"],
        censor: "[redacted]",
      },
    },
    trustProxy: process.env.TRUST_PROXY?.split(",").map((item) => item.trim()).filter(Boolean) ?? false,
    bodyLimit: 256 * 1024,
    genReqId: () => randomUUID(),
  });

  app.get("/health", async () => healthSchema.parse({ status: "ok" }));

  app.get("/ready", async (_request, reply) => {
    const body = await browser.health().catch(() => ({ database: false, worker: false }));
    const result = readySchema.parse({
      status: body.database && body.worker ? "ready" : "not_ready",
      database: body.database,
      worker: body.worker,
    });
    return reply.code(result.status === "ready" ? 200 : 503).header("Cache-Control", "no-store").send(result);
  });

  registerAuthRoutes(app, auth);
  registerProfileRoutes(app, auth);

  app.post("/admin", { bodyLimit: adminBodyLimit }, async (request, reply) => {
    if (!validControlRequest(request.headers)) return reply.code(403).send();
    if (!(await requireSession(auth, request, reply, true))) return;
    const parsed = operationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Проверьте данные запроса." });
    try {
      const result = await browser.applyAdmin(request.body);
      return reply.code(result.status).type("application/json").send(result.body);
    } catch {
      return reply.code(503).send();
    }
  });

  async function pauseRoute(request: any, reply: any, action: "pause" | "resume") {
    if (!validControlRequest(request.headers)) return reply.code(403).send();
    if (!(await requireSession(auth, request, reply, true))) return;
    const raw = (request.params as { scope?: string }).scope;
    const parsed = (raw === undefined ? z.object({}) : z.object({ scope: scopeSchema })).safeParse(raw === undefined ? {} : { scope: raw });
    if (!parsed.success) return reply.code(400).send();
    const campaign = raw;
    const latest = feed.state.latest;
    if (changing.value || !feed.state.online || !latest || (campaign && !latest.dual) ||
        (action === "resume" && latest.pending) || (campaign !== "all" && latest.pauseAll)) {
      return reply.code(409).send();
    }
    changing.value = true;
    try {
      const status = await browser.pause(action, campaign ?? "1");
      if (status !== 204) return reply.code(503).send();
      if (action === "resume" && !latest.workerOnline) await browser.resumeWorker();
      return reply.code(204).send();
    } catch {
      return reply.code(503).send();
    } finally {
      changing.value = false;
    }
  }

  for (const action of ["pause", "resume"] as const) {
    app.post("/" + action, (request, reply) => pauseRoute(request, reply, action));
    app.post("/" + action + "/:scope", (request, reply) => pauseRoute(request, reply, action));
  }

  app.get("/events", async (request, reply) => {
    if (!(await requireSession(auth, request, reply))) return;
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "Connection": "keep-alive",
    });
    feed.state.clients.add(raw);
    raw.on("close", () => feed.state.clients.delete(raw));
    feed.publish(true);
  });

  app.get("/post/:ref", async (request, reply) => {
    if (!(await requireSession(auth, request, reply))) return;
    const parsed = refSchema.safeParse((request.params as { ref?: string }).ref);
    if (!parsed.success) return reply.code(404).send();
    const ref = parsed.data;
    const chat = feed.state.latest?.chats.find((item) => item.entries.some((entry) => entry.ref === ref));
    if (!chat) return reply.code(404).send();
    const entry = chat.entries.find((item) => item.ref === ref)!;
    let url = entry.postUrl ?? "";
    if (!url) {
      url = await browser.lookupLink(ref).catch(() => null) ?? "";
    }
    const prefix = "https://max.ru/c" + chat.id + "/";
    if (url.startsWith(prefix) && /^[A-Za-z0-9_-]+$/.test(url.slice(prefix.length))) {
      return reply.code(302).header("Location", url).header("Referrer-Policy", "no-referrer").send();
    }
    return reply.code(404).type("text/plain; charset=utf-8").send(
      "MAX не вернул ссылку на этот пост. Проверьте доступ к чату и повторите попытку.");
  });

  app.get("/banner/:version", async (request, reply) => {
    if (!(await requireSession(auth, request, reply))) return;
    const version = (request.params as { version?: string }).version ?? "";
    if (version === "1" || version === "2") {
      if (feed.state.latest?.config) return reply.code(404).send();
      const first = version === "1";
      return sendBanner(reply, await readFile(first ? "message/image.webp" : "message/price.jpeg").catch(() => null),
        first ? "image/webp" : "image/jpeg");
    }
    if (!refSchema.safeParse(version).success) return reply.code(404).send();
    const config = feed.state.latest?.config;
    if (!config) return reply.code(404).send();
    if (!config.campaigns.some((campaign) => bannerVersions(campaign).includes(version))) return reply.code(404).send();
    const etag = '"' + version + '"';
    const cache = process.env.NODE_ENV === "production" ? "private, no-cache" : "private, max-age=86400, immutable";
    if (request.headers["if-none-match"] === etag)
      return reply.header("ETag", etag).header("Cache-Control", cache).code(304).send();
    const image = await browser.bannerImage(version).catch(() => null);
    if (image?.bytes.length) reply.header("ETag", etag).header("Cache-Control", cache);
    return sendBanner(reply, image?.bytes ?? null, image?.type ?? "image/webp");
  });

  function sendBanner(reply: any, body: Buffer | null, type: string) {
    if (!body?.length) return reply.code(404).send();
    if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
    return reply.code(200).header("Content-Type", type).send(body);
  }

  async function serveIndex(_request: unknown, reply: any) {
    const body = await readAsset("index.html");
    if (!body) return reply.code(503).type("text/plain").send("Web build not found. Run: npm run build:web");
    return reply.code(200).header("Content-Type", assetTypes[".html"]!).header("Cache-Control", "no-store").send(body);
  }
  app.get("/", serveIndex);
  for (const path of ["/login", "/register", "/forgot-password", "/reset-password", "/confirm-email"]) {
    app.get(path, serveIndex);
  }

  app.get("/assets/:name", async (request, reply) => {
    const name = (request.params as { name?: string }).name ?? "";
    if (!/^[\w.-]+$/.test(name)) return reply.code(404).send();
    const type = assetTypes[name.slice(name.lastIndexOf("."))];
    const body = type ? await readAsset("assets/" + name) : null;
    if (!body || !type) return reply.code(404).send();
    return reply.code(200).header("Content-Type", type)
      .header("Cache-Control", "public, max-age=31536000, immutable").send(body);
  });

  app.addHook("onClose", async () => feed.stop());
  if (options.startFeed !== false) feed.start();
  return { app, feed, browser };
}
