import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

export type AgentPrompt = Readonly<{ text: string; version: string }>;

export function createPromptLoader(file: URL) {
  let cached: { signature: string; prompt: AgentPrompt | null } | undefined;
  const signature = () => {
    const info = statSync(file, { bigint: true });
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
  };

  return function loadPrompt(): AgentPrompt | null {
    const before = signature();
    if (cached?.signature === before) return cached.prompt;

    const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "")
      .replace(/<!--[^]*?-->/g, "").replaceAll("\r\n", "\n").trim();
    if (before !== signature()) throw Error("Промпт изменился во время чтения. Повторите запрос.");
    const prompt = text ? Object.freeze({
      text,
      version: createHash("sha256").update(text).digest("hex"),
    }) : null;
    cached = { signature: before, prompt };
    return prompt;
  };
}

export const loadAgentPrompt = createPromptLoader(new URL("./prompts/agent.md", import.meta.url));

if (import.meta.main) {
  const prompt = loadAgentPrompt();
  console.log(prompt ? "Версия промпта " + prompt.version : "Промпт пока пуст.");
}
