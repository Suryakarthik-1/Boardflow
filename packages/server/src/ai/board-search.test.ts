import { afterEach, expect, it, vi } from "vitest";
import { createBoardSearch } from "./board-search.js";
import { loadConfig } from "../config.js";

afterEach(() => vi.unstubAllGlobals());

it("uses provider vector similarity for terms without keyword overlap", async () => {
  const request = vi.fn(async () => new Response(JSON.stringify({ data: [
    { index: 2, embedding: [1, 0] },
    { index: 0, embedding: [1, 0] },
    { index: 1, embedding: [0, 1] },
  ] })));
  vi.stubGlobal("fetch", request);
  const search = createBoardSearch(loadConfig({
    EMBEDDING_PROVIDER: "openai-compatible", EMBEDDING_BASE_URL: "http://127.0.0.1:1234/v1/", EMBEDDING_MODEL: "test-model",
  }));
  const result = await search("automobile", [{ id: "shape:b", text: "Workshop" }, { id: "shape:a", text: "Car" }]);
  expect(result).toEqual({ mode: "semantic", matches: [{ id: "shape:a", text: "Car", score: 1 }] });
  expect(request).toHaveBeenCalledWith("http://127.0.0.1:1234/v1/embeddings", expect.objectContaining({
    body: JSON.stringify({ model: "test-model", input: ["automobile", "Workshop", "Car"] }),
  }));
});

it("rejects inconsistent vector dimensions instead of silently ranking them", async () => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ data: [
    { index: 0, embedding: [1, 0] }, { index: 1, embedding: [1] },
  ] })));
  const search = createBoardSearch(loadConfig({ EMBEDDING_PROVIDER: "openai-compatible" }));
  await expect(search("car", [{ id: "shape:a", text: "Car" }])).rejects.toThrow("incompatible vectors");
});
