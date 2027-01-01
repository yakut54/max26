import { type Page } from "playwright";
import { access } from "node:fs/promises";
import { isStopped } from "../db/state-store.ts";

export let stopped = false;
export let closing = false;
process.on("SIGTERM",()=>{closing=true;});
process.on("SIGINT",()=>{closing=true;});

// Emergency stop files and a termination request stop the scheduler, also while it is idle.
export async function guard() {
  if(closing) throw Error("Scheduler shutdown");
  if (stopped || await access("/tmp/max26-stop").then(()=>true,()=>false) ||
      await isStopped().catch(()=>false)) {
    stopped=true;
    throw Error("Emergency stop");
  }
}

export async function check(page: Page) {
  await guard();
  if (new URL(page.url()).origin !== "https://web.max.ru" ||
      await page.locator('input[type=password],input[type=tel],iframe[src*="captcha" i]').first().isVisible() ||
      await page.getByText(/^(Log in|Sign in|Enter password|Scan QR code|CAPTCHA|Войти|Введите пароль)$/i).first().isVisible() ||
      (await page.getByRole("alert").allTextContents()).some(t => /limit|too many|restricted|try again|огранич|лимит|слишком много|попробуйте позже/i.test(t)))
    throw Error("MAX access interrupted");
}
