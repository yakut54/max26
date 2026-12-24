import type { Locator, Page } from "playwright";
import { maxLocators } from "./locators.ts";
import { normalizeName, StopProcessing, type Candidate } from "./subscriptions.ts";

async function readRows(rows: Locator, source: "local" | "global", requested: string): Promise<Candidate[]> {
  const data = await rows.evaluateAll((buttons, source) => buttons.flatMap((button) => {
    const content = Array.from(button.children).find((child) => child.tagName === "DIV");
    const fields = Array.from(content?.children ?? []).filter((child) => child.tagName === "SPAN");
    const name = fields[0]?.textContent?.trim();
    if (!name) return [];
    const metadata = source === "global" ? fields[1]?.textContent?.trim() ?? "" : "";
    const identity = metadata.match(/^@[a-zA-Z0-9_]+/)?.[0];
    return [{ name, identity }];
  }), source);
  return data
    .filter((item) => source === "global" || normalizeName(item.name) === normalizeName(requested))
    .map((item) => ({ ...item, source, kind: "unknown" }));
}

export async function searchChannels(page: Page, name: string): Promise<Candidate[]> {
  const locators = maxLocators(page);
  await locators.search.waitFor({ state: "visible" });
  await locators.search.click();
  await locators.search.fill("");
  await locators.globalHeader.waitFor({ state: "hidden" });
  await locators.search.click();
  await locators.search.fill(name);
  await locators.globalHeader.or(locators.noResults).waitFor({ state: "visible", timeout: 20_000 });
  if (await locators.noResults.isVisible() && !await locators.globalHeader.isVisible()) return [];
  const more = locators.globalMore;
  for (let expansions = 0; await more.isVisible(); expansions++) {
    if (expansions >= 10) throw new StopProcessing("Global search result list exceeds safe inspection limit");
    const before = await locators.globalRows.count();
    await more.click();
    await page.waitForFunction(({ count }) => {
      const header = Array.from(document.querySelectorAll("span")).find((node) => node.textContent?.trim() === "Global search");
      if (!header) return false;
      let rows = 0;
      for (let element = header.nextElementSibling; element; element = element.nextElementSibling) {
        if (element.tagName === "SPAN" && element.textContent?.trim() === "Messages") break;
        if (element.tagName === "BUTTON") rows++;
      }
      return rows > count;
    }, { count: before }, { timeout: 15_000 });
  }
  const global = await readRows(locators.globalRows, "global", name);
  const local = await readRows(locators.localRows, "local", name);
  if (global.length === 0 && local.length === 0 && !await locators.noResults.isVisible()) {
    throw new StopProcessing("Search completion or result structure could not be confirmed");
  }
  return [...local, ...global];
}

export async function openSearchResult(page: Page, candidate: Candidate): Promise<void> {
  const locators = maxLocators(page);
  const rows = candidate.source === "local" ? locators.localRows : locators.globalRows;
  let result = rows.filter({ has: page.getByText(candidate.name, { exact: true }) });
  if (candidate.identity) result = result.filter({ has: page.getByText(candidate.identity, { exact: true }) });
  if (await result.count() !== 1) throw new StopProcessing("Search result changed or is no longer unique");
  await result.click();
}
