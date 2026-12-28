import type { Locator } from "playwright";

// Node has EventTarget but no document. Feed events into the same observer used in Chromium.
export function domFixture() {
  const events = new EventTarget();
  let disconnected = false;
  let mutation: () => void = () => {};
  const root = {
    async elementHandle() {
      return {
        async evaluateHandle(observe: (target: EventTarget) => unknown) {
          const previous = globalThis.MutationObserver;
          globalThis.MutationObserver = class {
            constructor(callback: () => void) { mutation = callback; }
            observe() {}
            disconnect() { disconnected = true; }
          } as unknown as typeof MutationObserver;
          try {
            const watcher = observe(events);
            return {
              evaluate: async (fn: (watch: unknown, arg: unknown) => unknown, arg: unknown) => fn(watcher, arg),
              dispose: async () => {},
            };
          } finally {
            globalThis.MutationObserver = previous;
          }
        },
        dispose: async () => {},
      };
    },
  } as unknown as Locator;
  return { root, events, mutate: () => mutation(), disconnected: () => disconnected };
}
