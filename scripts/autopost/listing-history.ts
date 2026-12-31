import type { Page } from "playwright";
import { waitForEarlierRows } from "../max/chat-history.ts";
import { readMessages } from "../max/max-messages.ts";
import { dayStart } from "./autopost-model.ts";
import { defaultMessageLimit } from "../passenger/passenger.ts";

function cutoff(now: number) {
  return Math.max(dayStart(now) + 5 * 3600000, now - 3600000);
}

export function inListingWindow(sentAt: number | undefined, now: number) {
  return sentAt !== undefined && sentAt >= cutoff(now) && sentAt <= now;
}

// MAX only keeps a moving window of the feed in the DOM. Keep a shared row between reads.
export async function* listingPages(page: Page) {
  const rows = page.locator("main [data-window-chat-key]");
  const bottom = page.getByRole("main").getByRole("button",{name:/Scroll to.*end/i});
  const path = new URL(page.url()).pathname;
  const seen = new Set<string>();
  const earliest = cutoff(Date.now());
  let moved = false;
  try {
    for (let step = 0; step < 6; step++) {
      const first = await rows.first().getAttribute("data-window-chat-key");
      const messages = await readMessages(page,true,defaultMessageLimit);
      if (!first || new URL(page.url()).pathname !== path) throw Error("MAX сменил чат во время поиска.");
      const fresh = messages.reverse().filter(m=>!seen.has(m.key)).slice(0,defaultMessageLimit-seen.size);
      for (const m of fresh) seen.add(m.key);
      if (fresh.length) yield fresh;
      if (seen.size >= defaultMessageLimit || step === 5 ||
        fresh.some(m=>m.at !== undefined && m.at < earliest)) return;
      const aligned = await rows.first().evaluate((row,key)=>{
        if (row.getAttribute("data-window-chat-key") !== key) return false;
        row.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});
        return true;
      },first);
      if (!aligned) throw Error("История чата изменилась во время поиска.");
      moved = true;
      if (!await waitForEarlierRows(page,first,1800,true)) return;
    }
  } finally {
    if (moved && new URL(page.url()).pathname === path && await bottom.isVisible()) {
      await bottom.click();
      await bottom.waitFor({state:"hidden"});
    }
  }
}
