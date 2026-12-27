export const workerPath = "/profile/max26-worker.json";

export type WorkerFailure = {
  at: number;
  reason: "browser" | "timeout" | "killed" | "exit";
  retryAt?: number;
};
