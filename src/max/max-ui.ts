import type { Page } from "playwright";
import { maxLocators } from "./locators.ts";
import { searchChannels, openSearchResult } from "./search.ts";
import { StopProcessing, type Candidate, type Membership, type SubscriptionUi } from "./subscriptions.ts";

export class MaxSubscriptionUi implements SubscriptionUi {
  private candidate?: Candidate;
  private readonly page: Page;
  private readonly expectedAccount: string;

  constructor(page: Page, expectedAccount: string) {
    this.page = page;
    this.expectedAccount = expectedAccount;
  }

  private async checkRestrictions(): Promise<void> {
    const alerts = await maxLocators(this.page).alert.allTextContents();
    if (alerts.some((text) => /rate limit|too many|try again later|captcha|restricted|restriction|лимит|слишком много|попробуйте позже|ограничен|капча/i.test(text))) {
      throw new StopProcessing("MAX displayed a restriction or verification challenge");
    }
    if (new URL(this.page.url()).origin !== "https://web.max.ru") {
      throw new StopProcessing("MAX session is no longer available");
    }
  }

  async verifyAccount(): Promise<void> {
    const locators = maxLocators(this.page);
    try {
      await this.checkRestrictions();
      await locators.settings.click();
      await locators.settingsHeading.waitFor({ state: "visible" });
      const account = this.page.getByText(this.expectedAccount, { exact: true });
      if (await account.count() !== 1 || !await account.isVisible()) {
        throw new StopProcessing("Expected working account was not confirmed");
      }
      await locators.security.click();
      await locators.safeMode.waitFor({ state: "visible" });
      await locators.safeMode.isChecked();
      await locators.all.click();
      await locators.search.waitFor({ state: "visible" });
    } catch (error) {
      if (error instanceof StopProcessing) throw error;
      throw new StopProcessing("Authorization or account security interface could not be verified");
    }
  }

  async search(name: string): Promise<Candidate[]> {
    await this.checkRestrictions();
    const candidates = await searchChannels(this.page, name);
    await this.checkRestrictions();
    return candidates;
  }

  async open(candidate: Candidate): Promise<"channel" | "group" | "unknown"> {
    await this.checkRestrictions();
    await openSearchResult(this.page, candidate);
    const main = maxLocators(this.page).main;
    await main.getByRole("heading", { name: candidate.name, exact: true }).waitFor({ state: "visible" });
    this.candidate = candidate;
    // Require an explicit type indicator in the title area. A generic chat is insufficient.
    const header = main.locator("header").filter({ has: this.page.getByRole("heading", { name: candidate.name, exact: true }) });
    if (await header.count() !== 1) return "unknown";
    const channel = header.getByText(/^\s*[\d,.\s]+ subscribers?\s*$/i);
    const group = header.getByText(/^\s*[\d,.\s]+ members?\s*$/i);
    if (await channel.count() === 1 && await channel.isVisible()) return "channel";
    if (await group.count() === 1 && await group.isVisible()) return "group";
    return "unknown";
  }

  private panel() {
    if (!this.candidate) throw new StopProcessing("No verified channel or group is open");
    return maxLocators(this.page).main;
  }

  async membership(): Promise<Membership> {
    await this.checkRestrictions();
    const panel = this.panel();
    const heading = panel.getByRole("heading", { name: this.candidate?.name, exact: true });
    if (await heading.count() !== 1 || !await heading.isVisible()) {
      throw new StopProcessing("The active channel or group changed");
    }
    const actions = panel.locator("header, footer");
    const join = actions.getByRole("button", { name: /^(Join|Subscribe|Request to join)$/i });
    const pending = actions.getByText(/^(Request sent|Pending approval)$/i);
    const joined = actions.getByRole("button", { name: /^(Leave|Unsubscribe)$/i });
    await join.or(pending).or(joined).waitFor({ state: "visible", timeout: 10_000 });
    const states = [
      { locator: join, state: "available" as const },
      { locator: pending, state: "pending" as const },
      { locator: joined, state: "joined" as const },
    ];
    const visible: Membership[] = [];
    for (const state of states) {
      if (await state.locator.count() === 1 && await state.locator.isVisible()) visible.push(state.state);
    }
    if (visible.length !== 1) throw new StopProcessing("Membership state is ambiguous or unsupported");
    return visible[0];
  }

  async join(): Promise<void> {
    if (await this.membership() !== "available") return;
    const actions = this.panel().locator("header, footer");
    await actions.getByRole("button", { name: /^(Join|Subscribe|Request to join)$/i }).click();
    await actions.getByRole("button", { name: /^(Leave|Unsubscribe)$/i })
      .or(actions.getByText(/^(Request sent|Pending approval)$/i))
      .waitFor({ state: "visible", timeout: 10_000 });
  }
}
