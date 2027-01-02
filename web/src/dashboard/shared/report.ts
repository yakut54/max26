// Shape of the report the dashboard server streams. scripts/dashboard.ts typechecks the server against it.
export type Gap = "missing" | "overlap" | "limit" | "unavailable";

export type Check = {
  at: number;
  reason: string;
  count?: number;
  gap?: Gap;
  shared?: number;
  retry?: boolean;
};

export type Entry = {
  ref?:string;
  postUrl?:string;
  at: number | null;
  source: "snapshot" | "confirmed";
  threshold: number;
  campaign?: number;
  version?: string;
};

export type ChatReport = {
  id: string;
  name: string;
  threshold?: number;
  check?: Check;
  second?: Check;
  shared?: number;
  entries: Entry[];
};

export type Report = {
  visits?: (Check & {chatId: string; campaign?: number; pass: number})[];
  auto?:import("../../../../scripts/autopost/autopost-model.ts").AutoReport;
  config?:import("../../../../scripts/admin/admin-model.ts").Catalog;
  pauses?:Record<number,boolean>;
  queues?:Record<number,{cursor:number;pass:number;nextAt?:number;pausedAt?:number;targets?:string[];checks:Record<string,Check>}>;
  pauseSecond?: boolean;
  pauseAll?: boolean;
  
  dual?: {
    active: number;
    pending?: number;
    waitReason?: "interval" | "empty";
    pausedAt?: number;
    versions: Record<number, string>;
    materials: Record<string, { text: string; mime: string }>;
    second: { cursor: number; pass: number; pausedAt?: number };
  };

  totalChats?: number;
  // "continuous" marks the scheduler without a daily window: "end" is then open.
  run?: { status: "running" | "finished" | "stopped"; end: number; continuous?: boolean };
  pass?: number;
  cursor: number;
  completedPasses: number;
  nextAt: number;
  current?: string;
  pending?: string;
  reviews?:Record<string,{campaign:number;at:number;version:string;attempts?:number;nextAt?:number;reason?:string}>;
  pausedAt?: number;
  chats: ChatReport[];
  pause?: boolean;
  workerOnline?: boolean;
  workerFailure?: import("../../../../scripts/scheduler/worker-status.ts").WorkerFailure;
};

export type FeedEvent = {
  online: boolean;
  latest: Report | null;
  lastRead: number;
};
