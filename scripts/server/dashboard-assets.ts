import { readFile } from "node:fs/promises";
import type { FastifyInstance, FastifyReply } from "fastify";

const webRoot = new URL("../../dist/web/", import.meta.url);
export const assetTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};

// Reads one file of the web build by its path relative to the build root. Returns null when absent.
export async function readAsset(path: string) {
  return readFile(new URL(path, webRoot)).catch(() => null);
}

export function registerAssets(app: FastifyInstance) {
  async function serveIndex(_request: unknown, reply: FastifyReply) {
    const body = await readAsset("index.html");
    if (!body) return reply.code(503).type("text/plain").send("Web build not found. Run: npm run build:web");
    return reply.code(200).header("Content-Type", assetTypes[".html"]!).header("Cache-Control", "no-store").send(body);
  }
  for (const path of ["/", "/login", "/register", "/forgot-password", "/reset-password", "/confirm-email"]) {
    app.get(path, serveIndex);
  }

  app.get<{ Params: { name: string } }>("/assets/:name", async (request, reply) => {
    const { name } = request.params;
    if (!/^[\w.-]+$/.test(name)) return reply.code(404).send();
    const type = assetTypes[name.slice(name.lastIndexOf("."))];
    const body = type ? await readAsset("assets/" + name) : null;
    if (!body || !type) return reply.code(404).send();
    return reply.code(200).header("Content-Type", type)
      .header("Cache-Control", "public, max-age=31536000, immutable").send(body);
  });
}
