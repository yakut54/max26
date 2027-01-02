import { createHmac } from "node:crypto";

export function workspaceToken(workspace: string) {
  const secret = process.env.BROWSER_TOKEN ?? "";
  if (secret.length < 16) throw Error("BROWSER_TOKEN is required");
  return createHmac("sha256", secret).update("max26-browser:" + workspace).digest("hex");
}
