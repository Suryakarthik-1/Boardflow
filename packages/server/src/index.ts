import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { LogController } from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import { loadConfig } from "./config.js";
import { createPersistence } from "./store/persistence.js";
import { createPubSub } from "./store/pubsub.js";
import { RoomManager } from "./ws/rooms.js";
import { SyncServer } from "./ws/sync-server.js";
import { createLLMProvider } from "./ai/provider.js";
import { roomRoutes } from "./routes/rooms.js";
import { aiRoutes } from "./routes/ai.js";
import { snapshotRoutes } from "./routes/snapshots.js";
import { BoardSearchRequestSchema } from "@boardflow/shared";
import { boardAuth } from "./routes/board-auth.js";
import { createBoardSearch } from "./ai/board-search.js";

const config = loadConfig();
if (config.REDIS_URL && !config.MONGODB_URI) throw new Error("Redis sync requires shared MongoDB persistence.");

// Board links carry credentials in their query string; don't log raw request URLs.
const app = Fastify({ logger: true, logController: new LogController({ disableRequestLogging: true }) });
await app.register(cors, {
  origin:
    config.CLIENT_ORIGIN === "*"
      ? true
      : config.CLIENT_ORIGIN.split(",").map((s) => s.trim()),
});

const persistence = createPersistence(config);
await persistence.connect();

const pubsub = config.REDIS_URL ? createPubSub(config) : undefined;
const rooms = new RoomManager(persistence, pubsub);
const llm = createLLMProvider(config);

app.get("/health", async () => ({
  ok: true,
  service: "boardflow-server",
  aiProvider: config.AI_PROVIDER,
}));

await app.register(roomRoutes(rooms));
await app.register(aiRoutes(llm, rooms));
await app.register(snapshotRoutes(rooms));
const searchBoard = createBoardSearch(config);
app.post("/api/rooms/:roomId/search", { preHandler: boardAuth(rooms) }, async (req, reply) => {
  const parsed = BoardSearchRequestSchema.safeParse(req.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid search. Use no more than 120 text shapes." });
  try { return await searchBoard(parsed.data.query, parsed.data.objects); }
  catch { return reply.code(502).send({ error: "The embedding provider did not return usable results." }); }
});

// In production / container builds, serve the built Vite client from the same server
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidatePaths = [
  path.resolve(__dirname, "../../client/dist"),
  path.resolve(__dirname, "../client/dist"),
  path.resolve(process.cwd(), "packages/client/dist"),
  path.resolve(process.cwd(), "client/dist"),
];
const clientDist = candidatePaths.find((p) => fs.existsSync(p));

if (clientDist) {
  app.log.info({ clientDist }, "serving static client bundle");
  await app.register(fastifyStatic, {
    root: clientDist,
    prefix: "/",
    wildcard: false,
  });

  app.setNotFoundHandler(async (req, reply) => {
    if (req.raw.url?.startsWith("/api") || req.raw.url?.startsWith("/ws")) {
      return reply.code(404).send({ error: "not_found" });
    }
    return reply.sendFile("index.html");
  });
}

await app.listen({ port: config.PORT, host: "0.0.0.0" });

// Attach the WebSocket sync server to the same HTTP server. Doing this after
// `listen` (rather than via a plugin) keeps the raw `ws` upgrade handling —
// and its share-token auth — explicit.
new SyncServer(app.server, rooms, pubsub);

const shutdown = async () => {
  app.log.info("shutting down");
  await rooms.flush();
  await pubsub?.close();
  await persistence.disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
