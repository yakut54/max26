import { spawn } from "node:child_process";
import { accountBinding, bindAccount } from "../db/account-binding.ts";
import { isStopped } from "../db/state-store.ts";
import { workerSocketOnline } from "../history.ts";
import { checkLogin } from "../max/account.ts";
import type { MaxConnection } from "./browser-client.ts";

let checking: { link: string; result: Promise<MaxConnection> } | undefined;
let starting = false;

export async function startWorker() {
  if (starting || (await isStopped()) || (await workerSocketOnline())) return;
  if (starting) return;
  starting = true;
  const child = spawn(process.execPath, ["scripts/worker.ts"], {
    cwd: "/app",
    stdio: "inherit",
  });
  child.on("error", () => {
    starting = false;
  });
  child.on("exit", () => {
    starting = false;
  });
}

async function connect(link: string): Promise<MaxConnection> {
  const binding = await accountBinding();
  if (!binding || binding.link !== link) return { status: "mismatch" };
  if (binding.bound === link && (await workerSocketOnline()))
    return { status: "ready" };
  const result = await checkLogin(link);
  if (result.status !== "ready") return result;
  if (!(await bindAccount(link))) return { status: "duplicate" };
  if (!binding.bound) await startWorker();
  return { status: "ready" };
}

export async function connectAccount(link: string) {
  if (checking) return checking.link === link ? checking.result : { status: "waiting" } as const;
  const result = connect(link).finally(() => {
    checking = undefined;
  });
  checking = { link, result };
  return result;
}

export async function resumeAccount() {
  const binding = await accountBinding();
  if (binding?.bound && binding.link === binding.bound) await startWorker();
}
