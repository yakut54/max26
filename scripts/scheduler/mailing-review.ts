import { confirmMailing, queue } from "./dual.ts";
import { nextPassAt, type Rules, type State } from "./scheduler.ts";

import type { ReviewRequest } from "../admin/admin-model.ts";
export type { ReviewRequest };

export function currentReview(state: State, chatId: string) {
  if (state.reviews?.[chatId]) return state.reviews[chatId];
  const dual = state.dual;
  const campaign = dual?.pending;
  if (!dual || !campaign || state.pending !== chatId ||
    (state.run?.status !== "stopped" && state.run?.status !== "running")) return;
  const check = queue(dual, campaign).checks[chatId];
  if (check?.reason !== "ready") return;
  return { campaign, at: check.at, version: dual.versions[campaign] };
}

export function validateReview(state: State, request: ReviewRequest) {
  const review = currentReview(state, request.chatId);
  if (!review || review.campaign !== request.campaign || review.at !== request.at)
    throw Error("Попытка изменилась. Обновите страницу.");
  if (!["check", "published", "absent"].includes(request.choice))
    throw Error("Выберите результат проверки.");
  return review;
}

export function resolveReview(state: State, request: ReviewRequest, rules: Rules, now: number,
  draw: (min: number, max: number) => number, receipt?: {key:string;at:number}) {
  const review = validateReview(state, request);
  const { chatId, campaign, choice } = request;
  const dual = state.dual!;
  const q = queue(dual, campaign);
  const pending = state.pending === chatId;
  if (choice === "check" && !receipt) throw Error("MAX не подтвердил публикацию.");
  if (choice === "absent") {
    q.checks[chatId] = { at: now, reason: "review_absent" };
    if (pending) {
      delete state.pending;
      delete dual.pending;
    } else delete state.reviews![chatId];
    q.nextAt = Math.max(q.nextAt ?? 0, now + 60000);
  } else {
    const key = receipt?.key ?? "manual:" + review.at;
    confirmMailing(state, chatId, campaign, key, receipt?.at ?? review.at, rules, draw);
  }
  if (pending && q.targets?.[q.cursor] === chatId) {
    q.cursor++;
    if (q.cursor === q.targets.length) {
      q.cursor = 0;
      q.pass++;
      q.nextAt = nextPassAt(now, q.nextAt);
    }
  }
}
