import { AsyncLocalStorage } from "node:async_hooks";

export const LEGACY_WORKSPACE = "max26-Y";
const storage = new AsyncLocalStorage<string>();
const pattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function assertWorkspace(value: string) {
  if (!pattern.test(value)) throw Error("Invalid workspace");
  return value;
}

export function currentWorkspace(): string {
  const value = storage.getStore() ?? process.env.MAX26_WORKSPACE ?? LEGACY_WORKSPACE;
  return assertWorkspace(value);
}

export function runWithWorkspace<T>(workspace: string, work: () => T): T {
  return storage.run(assertWorkspace(workspace), work);
}

export function socketName(kind: "worker" | "publications", workspace = currentWorkspace()) {
  const suffix = workspace === LEGACY_WORKSPACE ? "Y" : "ws-" + workspace;
  return "\0max26-" + kind + "-" + suffix;
}
