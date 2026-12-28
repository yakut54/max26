import type { Page } from "playwright";
import { waitForDom } from "./dom-events.ts";

export type MessageMedia =
  | { state: "ready"; images: string[] }
  | { state: "unsupported" };

export async function waitForMedia(page: Page, key: string, quiet: number): Promise<MessageMedia> {
  const row = page.locator('main [data-window-chat-key="' + key + '"]');
  return waitForDom(page.getByRole("main"), async () => {
    if (await row.count() !== 1) return;
    return row.evaluate(async (element): Promise<MessageMedia | undefined> => {
      if (element.querySelector("video,audio")) return {state:"unsupported"};
      if (element.querySelector('[aria-busy="true"],[role="progressbar"],.spinner,.loader,.skeleton')) return;
      const tiles = Array.from(element.querySelectorAll("button.tile"));
      const images: string[] = [];
      for (const tile of tiles) {
        const image = tile.querySelector("img");
        if (!image?.complete || !image.naturalWidth) return;
        const src = image.currentSrc || image.src;
        if (!src || !await image.decode().then(()=>true,()=>false)) return;
        if (!image.isConnected || src !== (image.currentSrc || image.src)) return;
        images.push(src);
      }
      if (!element.isConnected || element.querySelectorAll("button.tile").length !== images.length) return;
      return {state:"ready",images};
    });
  }, {quiet, timeout:8000});
}
