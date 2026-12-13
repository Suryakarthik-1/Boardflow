import type { FastifyInstance } from "fastify";
import { SnapshotCreateRequestSchema } from "@boardflow/shared";
import type { RoomManager } from "../ws/rooms.js";
import { boardAuth } from "./board-auth.js";

/**
 * Version history: capture a room's document at a point in time and restore it
 * later. A snapshot is the full Yjs state encoded as a single update, returned
 * as raw bytes the client applies to a fresh document.
 */
export function snapshotRoutes(rooms: RoomManager) {
  return async (app: FastifyInstance) => {
    app.addHook("preHandler", boardAuth(rooms));
    app.post("/api/rooms/:roomId/snapshots", async (req, reply) => {
      const { roomId } = req.params as { roomId: string };
      const parsed = SnapshotCreateRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) return reply.code(400).send({ error: "Invalid snapshot label." });
      const snapshot = await rooms.createSnapshot(roomId, parsed.data.label);
      if (!snapshot) return reply.code(404).send({ error: "not_found" });
      return snapshot;
    });

    app.get("/api/rooms/:roomId/snapshots", async (req) => {
      const { roomId } = req.params as { roomId: string };
      return { snapshots: await rooms.listSnapshots(roomId) };
    });

    app.get("/api/rooms/:roomId/snapshots/:snapshotId", async (req, reply) => {
      const { roomId, snapshotId } = req.params as { roomId: string; snapshotId: string };
      const bytes = await rooms.loadSnapshot(roomId, snapshotId);
      if (!bytes) return reply.code(404).send({ error: "not_found" });
      return reply.type("application/octet-stream").send(Buffer.from(bytes));
    });
  };
}
