import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { withMaxPage } from "../src/max/browser-connection.ts";
import { MaxSubscriptionUi } from "../src/max/max-ui.ts";
import { subscribeToChannels, uniqueNames, StopProcessing, type Result } from "../src/max/subscriptions.ts";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      file: { type: "string" },
      channel: { type: "string" },
      account: { type: "string", default: "Y" },
    },
  });
  if (values.file && values.channel) throw new Error("Specify either --file or --channel");
  const data: unknown = values.channel !== undefined
    ? [values.channel]
    : JSON.parse(await readFile(values.file ?? "channels.json", "utf8"));
  if (!Array.isArray(data) || !data.every((name) => typeof name === "string" && name.trim())) {
    throw new Error("Expected a JSON array of nonempty channel names");
  }
  const names = uniqueNames(data as string[]);
  const report = (result: Result) => console.log(JSON.stringify(result));
  let results: Result[];
  try {
    results = await withMaxPage((page) => subscribeToChannels(
      new MaxSubscriptionUi(page, values.account),
      names,
      { dryRun: values["dry-run"], onResult: report },
    ));
  } catch (error) {
    const reason = error instanceof StopProcessing ? error.message : "Browser connection failed";
    results = names.map((requested) => ({ requested, status: "not_checked", reason }));
    results.forEach(report);
  }
  if (results.some((result) => result.status === "error" || result.status === "not_checked")) process.exitCode = 1;
}

main().catch(() => {
  console.error("Invalid arguments or input file");
  process.exitCode = 1;
});
