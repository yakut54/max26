import type { Writable } from "node:stream";
import { channelNames, exportChannels } from "../channel-export.ts";
import type { Report as PageReport } from "../../web/src/dashboard/shared/report.ts";
import type { BrowserApi } from "./browser-client.ts";

export type FeedState = {
  clients: Set<Writable>;
  latest: PageReport | null;
  online: boolean;
  lastRead: number;
};

export function createFeed(browser: BrowserApi, localExport = true) {
  const state: FeedState = { clients: new Set(), latest: null, online: false, lastRead: 0 };
  let previousVersion = "";
  let lastPublish = 0;
  let lastSent = "";
  let timer: NodeJS.Timeout | undefined;
  let polling: Promise<void> | undefined;
  let exportedRevision: number | undefined;
  let exporting = false;

  function syncChannels(config: NonNullable<PageReport["config"]>) {
    if (exporting || exportedRevision === config.revision) return;
    exporting = true;
    exportedRevision = config.revision;
    exportChannels(config.chats).catch((error: NodeJS.ErrnoException) => {
      console.error(new Date().toISOString(), "Channel export failed", error.code);
    }).finally(() => { exporting = false; });
  }

  function publish(force = false) {
    const data = "data: " + JSON.stringify({
      online: state.online,
      latest: state.latest,
      lastRead: state.lastRead,
    }) + "\n\n";
    if (!force && data === lastSent) return;
    lastSent = data;
    for (const client of state.clients) {
      if (!client.destroyed) client.write(data);
    }
  }

  async function readSnapshot() {
    try {
      const snapshot = await browser.snapshot();
      const changed = snapshot.version !== previousVersion;
      const stale = Date.now() - lastPublish >= 5000;
      if (!changed && !stale) return;
      previousVersion = snapshot.version;
      const parsed = JSON.parse(snapshot.value) as PageReport | null;
      const config = parsed?.config;
      if (config && localExport) syncChannels(config);
      state.latest = parsed && {
        ...parsed,
        totalChats: config ? channelNames(config.chats).length : parsed.chats.length,
      };
      state.lastRead = Date.now();
      state.online = true;
      lastPublish = Date.now();
      publish();
    } catch {
      if (state.online) {
        state.online = false;
        publish(true);
      }
    }
  }

  function poll() {
    return polling ??= readSnapshot().finally(() => { polling = undefined; });
  }

  function start() {
    if (timer) return;
    void poll();
    timer = setInterval(() => { void poll(); }, 1000);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  }

  return { state, publish, start, stop, poll };
}
