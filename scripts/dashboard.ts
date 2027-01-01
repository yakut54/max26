import { buildApp } from "./server/app.ts";
import { handleStartupError } from "./server/startup-error.ts";
import { listenOptions } from "./server/config.ts";
import { formatTime } from "./scheduler/scheduler.ts";
import type { Report } from "./history.ts";
import type { Report as PageReport } from "../web/src/dashboard/shared/report.ts";

// The page declares the report shape it renders; this fails typecheck once the server output stops fitting it.
type PageAcceptsReport = Report extends PageReport ? true : never;
export const pageAcceptsReport: PageAcceptsReport = true;

const { host, port } = listenOptions();
const address = "http://" + host + ":" + port;
const { app, feed, browser } = buildApp();

try {
  await app.listen({ host, port });
  console.log(formatTime(Date.now()), address);
} catch (error) {
  await handleStartupError(error as NodeJS.ErrnoException, address, port);
}

process.once("SIGTERM", () => { void app.close(); });
process.once("SIGINT", () => { void app.close(); });

// Keep references for diagnostics and graceful shutdown of the feed.
void feed;
void browser;
