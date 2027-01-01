import { readFile } from "node:fs/promises";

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
