import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLLMProvider } from "../ai/provider.js";
import { loadConfig } from "../config.js";
import { InMemoryPersistence } from "../store/persistence.js";
import { RoomManager } from "../ws/rooms.js";
import { aiRoutes } from "./ai.js";
import { snapshotRoutes } from "./snapshots.js";

describe("board tools access", () => {
  let app: ReturnType<typeof Fastify>;
  let room: Awaited<ReturnType<RoomManager["createRoom"]>>;
  let other: typeof room;

  beforeEach(async () => {
    app = Fastify();
    const rooms = new RoomManager(new InMemoryPersistence());
    room = await rooms.createRoom("Planning", "Alice");
    other = await rooms.createRoom("Design", "Bob");
    await app.register(aiRoutes(createLLMProvider(loadConfig({ AI_PROVIDER: "mock" })), rooms));
    await app.register(snapshotRoutes(rooms));
  });
  afterEach(async () => { await app.close(); });

  it("requires a room token before running AI", async () => {
    const options = { method: "POST" as const, url: `/api/rooms/${room.id}/ai`, payload: { feature: "summary", canvas: { objects: [] } } };
    expect((await app.inject(options)).statusCode).toBe(401);
    expect((await app.inject({ ...options, headers: { authorization: `Bearer ${room.shareToken}` } })).statusCode).toBe(200);
  });

  it("serves snapshot data only under its own authenticated room", async () => {
    const url = `/api/rooms/${room.id}/snapshots`;
    const headers = { authorization: `Bearer ${room.shareToken}` };
    expect((await app.inject({ url })).statusCode).toBe(401);
    const created = await app.inject({ method: "POST", url, headers, payload: { label: "v1" } });
    expect(created.statusCode).toBe(200);
    const { id } = created.json();
    expect((await app.inject({ url: `${url}/${id}`, headers })).headers["content-type"]).toContain("application/octet-stream");
    expect((await app.inject({ url: `/api/rooms/${other.id}/snapshots/${id}`,
      headers: { authorization: `Bearer ${other.shareToken}` },
    })).statusCode).toBe(404);
  });
});