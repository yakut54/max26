export type WorkerFailure = {
  at: number;
  reason: "browser" | "timeout" | "killed" | "exit";
  retryAt?: number;
  incident?: string;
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
