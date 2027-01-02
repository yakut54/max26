import { z } from "zod";
import { workspaceToken } from "./workspace-token.ts";

export type Snapshot = { version: string; value: string };
export type BrowserHealth = { database: boolean; worker: boolean };
export type BrowserImage = { bytes: Buffer; type: string };

export type MaxConnection = { status: "ready" | "mismatch" | "waiting" | "duplicate"; qr?: string };
export interface BrowserApi {
  connect?(link: string): Promise<MaxConnection>;
  health(): Promise<BrowserHealth>;
  snapshot(): Promise<Snapshot>;
  applyAdmin(body: unknown): Promise<{ status: number; body: string }>;
  pause(action: "pause" | "resume", scope: string): Promise<number>;
  resumeWorker(): Promise<void>;
  lookupLink(ref: string): Promise<string | null>;
  bannerImage(version: string): Promise<BrowserImage | null>;
}

const snapshotSchema = z.object({ version: z.string(), value: z.string() });
const healthSchema = z.object({ database: z.boolean(), worker: z.boolean() });
const linkSchema = z.object({ url: z.string().nullable() });

export function browserBaseUrl() {
  return (process.env.BROWSER_URL ?? "http://127.0.0.1:8788").replace(/\/+$/, "");
}

export function createBrowserClient(baseUrl = browserBaseUrl(), workspace = process.env.MAX26_WORKSPACE): BrowserApi {
  const token = workspace && !process.env.MAX26_WORKSPACE ? workspaceToken(workspace) : process.env.BROWSER_TOKEN ?? "";
  function headers(extra: Record<string, string> = {}) {
    return { ...extra, ...(token && { Authorization: "Bearer " + token }),
      ...(workspace && { "x-max26-workspace": workspace }) };
  }
  async function request(path: string, init: RequestInit = {}, timeout = 65000) {
    return fetch(baseUrl + path, {
      ...init,
      headers: headers(init.headers as Record<string, string> | undefined),
      signal: AbortSignal.timeout(timeout),
    });
  }
  return {
    async connect(link) {
      const response = await request("/account", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link }),
      }, 35000);
      if (!response.ok) throw Error("MAX account unavailable");
      return z.object({
        status: z.enum(["ready", "mismatch", "waiting", "duplicate"]),
        qr: z.string().optional(),
      }).parse(await response.json());
    },
    async health() {
      const response = await request("/health", {}, 3000);
      if (!response.ok) throw Error("Browser service unavailable");
      return healthSchema.parse(await response.json());
    },
    async snapshot() {
      const response = await request("/snapshot", {}, 15000);
      if (!response.ok) throw Error("Browser service unavailable");
      return snapshotSchema.parse(await response.json());
    },
    async applyAdmin(body) {
      const response = await request("/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.text() };
    },
    async pause(action, scope) {
      const response = await request("/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, scope }),
      }, 15000);
      return response.status;
    },
    async resumeWorker() {
      const response = await request("/worker/resume", { method: "POST" }, 15000);
      if (!response.ok) throw Error("Worker resume failed");
    },
    async lookupLink(ref) {
      const response = await request("/link/" + ref, {}, 65000);
      if (!response.ok) throw Error("Link lookup failed");
      return linkSchema.parse(await response.json()).url;
    },
    async bannerImage(version) {
      const response = await request("/image/" + version, {}, 15000);
      if (!response.ok) return null;
      const type = response.headers.get("content-type") ?? "application/octet-stream";
      return { bytes: Buffer.from(await response.arrayBuffer()), type };
    },
  };
}
