import { afterEach, expect, it, vi } from "vitest";
import { loadConfig } from "../config.js";
import { createLLMProvider, type CompletionInput } from "./provider.js";

const input: CompletionInput = { feature: "summary", system: "Return a JSON object.", user: "Summarize the board.", canvas: { objects: [] } };
const json = '{"feature":"summary","markdown":"Ready"}';
afterEach(() => vi.unstubAllGlobals());

it("uses OpenAI Responses with storage disabled and reads only message text", async () => {
  const fetcher = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ status: "completed", output: [
    { type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: json }] },
  ] }));
  vi.stubGlobal("fetch", fetcher);
  await expect(createLLMProvider(loadConfig({ AI_PROVIDER: "openai", OPENAI_API_KEY: "fixture" })).complete(input)).resolves.toBe(json);
  const [url, options] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.openai.com/v1/responses");
  expect(JSON.parse(String(options.body))).toMatchObject({ model: "gpt-6.3-astra", store: false, text: { format: { type: "json_object" } }, max_output_tokens: 4096 });
  expect(options.signal).toBeInstanceOf(AbortSignal);
});

it("uses DeepSeek Flash JSON mode and bounded non-thinking output", async () => {
  const fetcher = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ choices: [{ finish_reason: "stop", message: { content: json } }] }));
  vi.stubGlobal("fetch", fetcher);
  await expect(createLLMProvider(loadConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "fixture" })).complete(input)).resolves.toBe(json);
  const [url, options] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.deepseek.com/chat/completions");
  expect(JSON.parse(String(options.body))).toMatchObject({ model: "deepseek-flash", thinking: { type: "disabled" }, max_tokens: 4096 });
});

it("does not copy provider bodies into logged errors", async () => {
  vi.stubGlobal("fetch", async () => new Response("sensitive upstream payload", { status: 429 }));
  await expect(createLLMProvider(loadConfig({ AI_PROVIDER: "openai", OPENAI_API_KEY: "fixture" })).complete(input)).rejects.toThrow(/^openai returned HTTP 429$/);
});

it("rejects whitespace-only DeepSeek output", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: " " } }] }));
  await expect(createLLMProvider(loadConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "fixture" })).complete(input)).rejects.toThrow("No completed JSON output");
});
