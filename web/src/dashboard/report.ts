// Shape of the report the dashboard server streams. scripts/dashboard.ts typechecks the server against it.
export type Gap = "missing" | "overlap" | "limit" | "unavailable";

export type Check = {
  at: number;
  reason: string;
  count?: number;
  gap?: Gap;
  shared?: number;
};

export type Entry = {
  at: number | null;
  source: "snapshot" | "confirmed";
  threshold: number;
  campaign?: 1 | 2;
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
  pauseSecond?: boolean;
  pauseAll?: boolean;
  
  dual?: {
    active: 1 | 2;
    pending?: 1 | 2;
    waitReason?: "interval" | "empty";
    pausedAt?: number;
    versions: Record<1 | 2, string>;
    materials: Record<string, { text: string; mime: string }>;
    second: { cursor: number; pass: number; pausedAt?: number };
  };

  totalChats?: number;
  waiting?: string[];
  run?: { status: "running" | "finished" | "stopped"; end: number };
  pass?: number;
  cursor: number;
  completedPasses: number;
  nextAt: number;
  current?: string;
  pending?: string;
  pausedAt?: number;
  chats: ChatReport[];
  pause?: boolean;
  workerOnline?: boolean;
};

export type FeedEvent = {
  online: boolean;
  latest: Report | null;
  lastRead: number;
};
