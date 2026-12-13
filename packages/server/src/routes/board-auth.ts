import type { FastifyReply, FastifyRequest } from "fastify";
import type { RoomManager } from "../ws/rooms.js";

export function boardAuth(rooms: RoomManager) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const { roomId } = req.params as { roomId: string };
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    const role = token && await rooms.authenticate(roomId, token);
    if (!role) return reply.code(401).send({ error: "Board access requires a valid share link." });
    if (role === "viewer" && req.method !== "GET") {
      return reply.code(403).send({ error: "This board link is read-only." });
    }
  };
}