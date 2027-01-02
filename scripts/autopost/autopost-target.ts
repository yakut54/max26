import { chromium, type BrowserContext, type Page } from "playwright";
import { chatTab, sourceTab } from "../max/max-tabs.ts";
import { emptyEditor, openChat } from "../max/max-tabs.ts";
import { readDraft } from "../max/max-editor.ts";
import { type Autopost } from "./autopost-model.ts";
import { LoadingTimeout, waitForChat } from "../max/max-ready.ts";
import { attachmentDraft, textDraft } from "./draft-recovery.ts";
import { assertAccount } from "../max/account.ts";

// Only retire tabs created by the previous per-chat reader. A draft always takes priority.
export async function compactAutopostTabs(
  context: BrowserContext,
  config: Autopost,
) {
  const targetName = chatTab(config.target.id);
  const sourceNames = new Set(
    config.sources.map((source) => chatTab(source.id)),
  );
  const tabs: { page: Page; name: string; path: string }[] = [];
  for (const page of context.pages()) {
    const url = new URL(page.url());
    if (url.origin !== "https://web.max.ru") continue;
    const name = await page.evaluate(() => window.name);
    if (name === targetName || name === sourceTab || sourceNames.has(name))
      tabs.push({ page, name, path: url.pathname });
  }
  const targets = tabs.filter((tab) => tab.name === targetName);
  const target =
    targets.find((tab) => tab.path === config.target.id) ?? targets[0];
  const sources = tabs.filter(
    (tab) => tab.name === sourceTab || sourceNames.has(tab.name),
  );
  let reader = sources.find((tab) => tab.name === sourceTab);
  if (!reader) {
    for (const tab of sources) {
      if (
        tab.name === chatTab(tab.path) &&
        (await emptyEditor(tab.page, tab.name, tab.path))
      ) {
        reader = tab;
        break;
      }
    }
  }
  if (reader && reader.name !== sourceTab) {
    await reader.page.evaluate((name) => {
      window.name = name;
    }, sourceTab);
  }
  for (const tab of tabs) {
    if (tab === target || tab === reader || tab.name === sourceTab) continue;
    if (tab.path !== "/" && tab.name !== chatTab(tab.path)) continue;
    if (await emptyEditor(tab.page, tab.name, tab.path)) await tab.page.close();
  }
}

export function editorIssue(
  editable: boolean,
  attachments: number,
  draft: string,
  allowDraft: boolean,
) {
  if (attachments)
    return attachmentDraft;
  if (draft.trim() && !allowDraft)
    return textDraft;
  if (!editable)
    return "Редактор канала недоступен для ввода. Проверьте права публикации.";
}

export async function targetPage(
  context: BrowserContext,
  config: Autopost,
  account: string,
  allowDraft = false,
) {
  await assertAccount(context, account);
  const page = await openChat(context, config.target, account, true);
  try {
    await waitForChat(page, config.target.id);
  } catch (error) {
    if (error instanceof LoadingTimeout)
      throw new LoadingTimeout("MAX не завершил загрузку канала.");
    throw error;
  }
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const attachments = await main
    .getByRole("button", { name: "Delete attachment" })
    .count();
  const issue = editorIssue(
    await box.isEditable(),
    attachments,
    await readDraft(page),
    allowDraft,
  );
  if (issue) throw Error(issue);
  return page;
}

export async function inspectTarget(config: Autopost, account: string) {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  try {
    await targetPage(browser.contexts()[0], config, account);
  } finally {
    await browser.close();
  }
}
