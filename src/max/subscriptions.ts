export type Status =
  | "already_subscribed"
  | "subscribed"
  | "not_found"
  | "ambiguous"
  | "pending_approval"
  | "error"
  | "not_checked"
  | "would_subscribe";

export type Membership = "joined" | "available" | "pending";
export type Candidate = {
  name: string;
  kind: "channel" | "group" | "unknown";
  identity?: string;
  source?: "local" | "global";
};
export type Result = {
  requested: string;
  confirmed?: string;
  status: Status;
  reason: string;
  variants?: Candidate[];
};

export interface SubscriptionUi {
  verifyAccount(): Promise<void>;
  search(name: string): Promise<Candidate[]>;
  open(candidate: Candidate): Promise<"channel" | "group" | "unknown">;
  membership(): Promise<Membership>;
  join(): Promise<void>;
}

export class StopProcessing extends Error {}

export function normalizeName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const normalized = normalizeName(name);
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

export function exactCandidates(name: string, candidates: Candidate[]): Candidate[] {
  const result: Candidate[] = [];
  for (const candidate of candidates) {
    if (normalizeName(candidate.name) !== normalizeName(name)) continue;
    if (candidate.identity && result.some((item) =>
      item.identity === candidate.identity && item.kind === candidate.kind)) continue;
    result.push(candidate);
  }
  return result;
}

export async function subscribeToChannels(
  ui: SubscriptionUi,
  names: readonly string[],
  options: { dryRun: boolean; onResult?: (result: Result) => void },
): Promise<Result[]> {
  const results: Result[] = [];
  const record = (result: Result) => {
    results.push(result);
    options.onResult?.(result);
  };
  let stopReason: string | undefined;
  try {
    await ui.verifyAccount();
  } catch (error) {
    stopReason = error instanceof StopProcessing ? error.message : "Account verification failed";
  }
  for (const requested of uniqueNames(names)) {
    if (stopReason) {
      record({ requested, status: "not_checked", reason: stopReason });
      continue;
    }
    try {
      const candidates = await ui.search(requested);
      const exact = exactCandidates(requested, candidates);
      if (exact.length === 0) {
        record({ requested, status: "not_found", reason: "No exact match", variants: candidates });
        continue;
      }
      if (exact.length !== 1) {
        record({ requested, status: "ambiguous", reason: "Name or object type is ambiguous", variants: exact });
        continue;
      }
      const candidate = exact[0];
      const kind = await ui.open(candidate);
      if (kind === "unknown" || (candidate.kind !== "unknown" && candidate.kind !== kind)) {
        record({ requested, confirmed: candidate.name, status: "ambiguous", reason: "Object type was not confirmed", variants: exact });
        continue;
      }
      const initial = await ui.membership();
      const base = { requested, confirmed: candidate.name };
      if (initial === "joined") {
        record({ ...base, status: "already_subscribed", reason: "Membership confirmed" });
        continue;
      }
      if (initial === "pending") {
        record({ ...base, status: "pending_approval", reason: "Existing request is pending" });
        continue;
      }
      if (options.dryRun) {
        record({ ...base, status: "would_subscribe", reason: "Join control confirmed; dry run" });
        continue;
      }
      try {
        await ui.join();
      } catch (error) {
        if (error instanceof StopProcessing) throw error;
        // Recheck the resulting state even if the click timed out.
      }
      const after = await ui.membership();
      if (after === "joined") {
        record({ ...base, status: "subscribed", reason: "Membership confirmed after action" });
      } else if (after === "pending") {
        record({ ...base, status: "pending_approval", reason: "Request is pending" });
      } else {
        throw new StopProcessing("Join outcome unconfirmed; no retry performed");
      }
    } catch (error) {
      stopReason = error instanceof StopProcessing ? error.message : "Unexpected interface error; processing stopped";
      record({ requested, status: "error", reason: stopReason });
    }
  }
  return results;
}
