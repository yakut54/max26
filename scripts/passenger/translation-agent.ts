import { z } from "zod";
import { loadAgentPrompt } from "../agent-prompt.ts";
import { currentWorkspace } from "../db/workspace.ts";

const roles = ["passenger", "driver", "freight", "unknown"] as const;
const translation = z.object({ role: z.enum(roles), text: z.string().trim() }).strict();
export type Translation = z.infer<typeof translation>;
export type Translate = (text: string) => Promise<Translation | undefined>;

const cache = new Map<string, { expires: number; result: Translation }>();

export const translateWithAgent: Translate = async text => {
  const key = process.env.PROXYAPI_KEY?.trim();
  if (!key) return;
  const instructions = loadAgentPrompt();
  const prompt = instructions?.text.split("### Перевод с тувинского\n")[1]?.split("\n### ")[0];
  if (!prompt?.trim()) return;
  const cacheKey = JSON.stringify([currentWorkspace(), instructions?.version, text]);
  const saved = cache.get(cacheKey);
  if (saved && saved.expires > Date.now()) return saved.result;

  const response = await fetch("https://api.proxyapi.ru/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: "openai/gpt-4.1-mini",
      store: false,
      instructions: prompt,
      input: text,
      max_output_tokens: 1200,
      text: { format: {
        type: "json_schema", name: "translation", strict: true,
        schema: {
          type: "object", additionalProperties: false, required: ["role", "text"],
          properties: { role: { type: "string", enum: roles }, text: { type: "string" } },
        },
      } },
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error("ProxyAPI HTTP " + response.status);
  const result = await response.json();
  if (result.status !== "completed") return;
  const output = result.output?.flatMap((item: { content?: unknown[] }) => item.content ?? []);
  const answer = output?.find((part: { type: string }) => part.type === "output_text")?.text;
  if (typeof answer !== "string") return;
  const parsed = translation.parse(JSON.parse(answer));
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  cache.set(cacheKey, { expires: Date.now() + 3600000, result: parsed });
  return parsed;
};
