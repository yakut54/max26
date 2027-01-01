export type WorkerFailure = {
  at: number;
  reason: "browser" | "timeout" | "killed" | "exit";
  retryAt?: number;
};

export type WorkerConfig = {
  payload: string;
  end: number;
  startHour: number;
  stopHour: number;
  failures: number;
  continuous?: true;
  failure?: WorkerFailure;
};
