import { z } from "zod";
import type { BoardSearchResult } from "@boardflow/shared";
import type { Config } from "../config.js";

const vectorResponse = z.object({ data: z.array(z.object({ index: z.number().int(), embedding: z.array(z.number().finite()).min(1).max(8192) })) });

export function createBoardSearch(config: Config) {
  const mode = config.EMBEDDING_PROVIDER === "openai-compatible" ? "semantic" : "local-keyword";
  const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const vocabulary = (text: string) => new Set(tokens(text));

  return async (query: string, objects: { id: string; text: string }[]): Promise<BoardSearchResult> => {
    if (!objects.length) return { mode, matches: [] };
    let scores: number[];
    if (mode === "semantic") {
      const input = [query, ...objects.map(({ text }) => text)];
      const vectors = await embed(config, input);
      scores = vectors.slice(1).map((vector) => cosine(vectors[0]!, vector));
    } else {
      const queryVector = vocabulary(query);
      scores = objects.map(({ text }) => {
        const vector = vocabulary(text);
        if (!queryVector.size || !vector.size) return 0;
        const overlap = [...queryVector].filter((word) => vector.has(word)).length;
        return overlap / Math.sqrt(queryVector.size * vector.size);
      });
    }
    return { mode, matches: objects.map((object, i) => ({ ...object, score: scores[i]! }))
      .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 10) };
  };
}

async function embed(config: Config, input: string[]): Promise<number[][]> {
  const base = config.EMBEDDING_BASE_URL || "https://api.openai.com/v1";
  const key = config.EMBEDDING_API_KEY || config.OPENAI_API_KEY;
  const response = await fetch(`${base.replace(/\/+$/, "")}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: config.EMBEDDING_MODEL, input }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Embedding provider returned ${response.status}.`);
  const rows = vectorResponse.parse(await response.json()).data.sort((a, b) => a.index - b.index);
  if (rows.length !== input.length || rows.some(({ index, embedding }, i) => index !== i || embedding.length !== rows[0]?.embedding.length)) {
    throw new Error("Embedding provider returned incompatible vectors.");
  }
  return rows.map(({ embedding }) => embedding);
}

function cosine(a: number[], b: number[]) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
