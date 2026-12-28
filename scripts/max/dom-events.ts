import type { Locator } from "playwright";

export class LoadingTimeout extends Error {}

// Playwright runs this function in the page. Keep all state local to one wait.
function observe(root: Element) {
  let dirty = false;
  let wake: (() => void) | undefined;
  const notify = () => {
    if (wake) wake();
    else dirty = true;
  };
  const observer = new MutationObserver(notify);
  observer.observe(root, {
    subtree: true, childList: true, characterData: true, attributes: true,
  });
  const events = ["input", "change", "load", "error", "transitionend", "animationend"];
  // Image load and error do not bubble.
  for (const event of events) root.addEventListener(event, notify, true);

  return {
    wait(limit: number) {
      if (dirty) {
        dirty = false;
        return Promise.resolve();
      }
      return new Promise<void>(resolve => {
        const timer = setTimeout(() => finish(), limit);
        function finish() {
          clearTimeout(timer);
          wake = undefined;
          resolve();
        }
        wake = finish;
      });
    },
    close() {
      observer.disconnect();
      for (const event of events) root.removeEventListener(event, notify, true);
      wake?.();
    },
  };
}

type WaitOptions = {
  timeout: number;
  quiet?: number;
};

// Subscribe before the first read so a change between the read and the wait is never lost.
export async function waitForDom<T>(
  root: Locator,
  read: () => Promise<T | undefined>,
  { timeout, quiet = 0 }: WaitOptions,
): Promise<T> {
  const deadline = performance.now() + timeout;
  const element = await root.elementHandle({ timeout });
  if (!element) throw new LoadingTimeout("MAX editor is unavailable");
  const watcher = await element.evaluateHandle(observe).finally(() => element.dispose());
  let previous: string | undefined;
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutReached = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new LoadingTimeout("MAX did not finish loading")),
      Math.max(0, deadline - performance.now()));
  });
  try {
    while (performance.now() < deadline) {
      const value = await Promise.race([read(), timeoutReached]);
      const now = performance.now();
      if (now >= deadline) break;
      const key = JSON.stringify(value);
      if (key !== previous) {
        previous = key;
        since = now;
      }
      if (value !== undefined && now - since >= quiet) return value;
      // A candidate needs one final check at the end of its quiet window.
      const until = value === undefined ? deadline : Math.min(deadline, since + quiet);
      await Promise.race([
        watcher.evaluate((watch, ms) => watch.wait(ms), Math.ceil(until - now)),
        timeoutReached,
      ]);
    }
    throw new LoadingTimeout("MAX did not finish loading");
  } finally {
    clearTimeout(timer);
    await watcher.evaluate(watch => watch.close()).catch(() => {});
    await watcher.dispose().catch(() => {});
  }
}
