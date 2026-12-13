import type { FastifyInstance } from "fastify";
import { AIRequestSchema } from "@boardflow/shared";
import type { LLMProvider } from "../ai/provider.js";
import { runAIFeature } from "../ai/orchestrator.js";
import { boardAuth } from "./board-auth.js";
import type { RoomManager } from "../ws/rooms.js";

/**
 * Stateless AI endpoints: the client sends a snapshot of the canvas and gets
 * a schema-validated result back. Writing results back into the canvas is the
 * client's job (so the edits flow through the same Yjs sync path as everything
 * else).
 */
export function aiRoutes(provider: LLMProvider, rooms: RoomManager) {
  return async (app: FastifyInstance) => {
    app.post("/api/rooms/:roomId/ai", { preHandler: boardAuth(rooms) }, async (req, reply) => {
      const body = AIRequestSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "Invalid AI request." });
      try {
        return await runAIFeature(provider, body.data);
      } catch (err) {
        req.log.error(err, "AI feature failed");
        return reply.code(502).send({ error: "ai_failed" });
      }
    });
  };
}
