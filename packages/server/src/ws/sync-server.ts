import type { Server, IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { decoding, encoding } from "lib0";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import { Awareness } from "y-protocols/awareness";
import type { Doc } from "yjs";
import type { Role } from "@boardflow/shared";
import type { RoomManager } from "./rooms.js";
import type { PubSub } from "../store/pubsub.js";

/**
 * The multiplayer sync server.
 *
 * Speaks the y-protocols `sync` (CRDT document) and `awareness` (presence)
 * protocols over a WebSocket. Each connected client joins a room's live Yjs
 * document; the server routes edits between clients and persists the update
 * log via `RoomManager`.
 *
 * The handshake is symmetric so both directions converge: the client sends its
 * state vector, the server replies with the diff the client is missing, and
 * vice-versa. That is what lets an offline client replay its edits on
 * reconnection and end up with the exact same document as everyone else.
 *
 * RoomManager relays durable edits between instances. This server also relays
 * ephemeral awareness via Redis without adding it to the document history.
 */

// Outer protocol framing, matching the y-websocket wire format.
const messageSync = 0;
const messageAwareness = 1;
const messageQueryAwareness = 3;

const PUBSUB_ORIGIN = Symbol("pubsub");

interface ClientSocket extends WebSocket {
  role: Role;
  /** Awareness client IDs owned by this socket (for disconnect cleanup). */
  clientIds: Set<number>;
}

interface RoomSession {
  doc: Doc;
  awareness: Awareness;
  clients: Set<ClientSocket>;
  ready?: Promise<void>;
}

export class SyncServer {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  private sessions = new Map<string, RoomSession>();

  constructor(
    server: Server,
    private readonly rooms: RoomManager,
    private readonly pubsub?: PubSub,
  ) {
    server.on("upgrade", (req, socket, head) => {
      socket.on("error", () => socket.destroy());
      void this.handleUpgrade(req, socket, head).catch(() => this.reject(socket, 503));
    });
  }

  /** Authenticate the share token *before* completing the WebSocket upgrade. */
  private async handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const roomId = url.searchParams.get("room");
    const token = url.searchParams.get("token");
    const role = url.pathname === `/ws/${roomId}` && roomId && token && await this.rooms.authenticate(roomId, token);
    if (!roomId || !role) {
      this.reject(socket, 401);
      return;
    }

    const room = await this.rooms.getRoom(roomId);
    if (!room) return this.reject(socket, 401);
    const session = await this.ensureSession(room.id, room.doc);
    if (socket.destroyed) return;
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const client = ws as ClientSocket;
      client.role = role;
      client.clientIds = new Set();
      this.handleConnection(client, session);
    });
  }

  private handleConnection(ws: ClientSocket, session: RoomSession) {
    session.clients.add(ws);

    // Ask the client for anything it has that we don't (server → client step1),
    // then send the current presence of everyone already connected.
    if (ws.role !== "viewer") ws.send(encodeSyncStep1(session.doc));
    ws.send(encodeAwareness(session.awareness));

    ws.on("message", (data, binary) => {
      try {
        if (!binary) return ws.close(1003);
        this.onMessage(ws, session, toBytes(data));
      } catch { ws.close(1007); }
    });
    ws.on("close", () => {
      session.clients.delete(ws);
      awarenessProtocol.removeAwarenessStates(
        session.awareness,
        [...ws.clientIds],
        "server",
      );
    });
    ws.on("error", () => ws.close());
  }

  /** Register a room's broadcast handlers once, the first time it's joined. */
  private async ensureSession(roomId: string, doc: Doc): Promise<RoomSession> {
    const existing = this.sessions.get(roomId);
    if (existing) {
      await existing.ready;
      return existing;
    }

    const awareness = new Awareness(doc);
    awareness.setLocalState(null);
    const session: RoomSession = { doc, awareness, clients: new Set() };
    this.sessions.set(roomId, session);

    const broadcast = (update: Uint8Array, origin: unknown) => {
      const msg = encodeSyncUpdate(update);
      for (const client of session.clients) {
        if (client !== origin && client.readyState === WebSocket.OPEN) client.send(msg);
      }
    };
    doc.on("update", broadcast);
    const channel = `presence:${roomId}`;
    const publishPresence = (bytes: Uint8Array) => {
      void this.pubsub?.publish(channel, bytes).catch((error) => console.error("Presence relay failed:", error));
    };

    // Broadcast presence changes, and remember which awareness ids belong to
    // which socket so their cursors disappear on disconnect.
    awareness.on(
      "update",
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        if (origin instanceof WebSocket) {
          const ws = origin as ClientSocket;
          for (const id of added) ws.clientIds.add(id);
          for (const id of updated) ws.clientIds.add(id);
          for (const id of removed) ws.clientIds.delete(id);
        }
        const changed = [...added, ...updated, ...removed];
        if (changed.length === 0) return;
        const msg = encodeAwareness(awareness, changed);
        for (const client of session.clients) {
          if (client !== origin && client.readyState === WebSocket.OPEN) client.send(msg);
        }
        if (origin !== PUBSUB_ORIGIN && origin !== "timeout") {
          publishPresence(awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
        }
      },
    );

    if (this.pubsub) {
      const announce = async () => { publishPresence(new Uint8Array()); };
      session.ready = this.pubsub.subscribe(channel, (update) => {
        if (update.length === 0) {
          const local = [...session.clients].flatMap((client) => [...client.clientIds]).filter((id) => awareness.states.has(id));
          if (local.length) publishPresence(awarenessProtocol.encodeAwarenessUpdate(awareness, local));
        } else {
          try { awarenessProtocol.applyAwarenessUpdate(awareness, update, PUBSUB_ORIGIN); }
          catch { /* Ignore an invalid ephemeral message. */ }
        }
      }, announce).then(announce);
      try { await session.ready; }
      catch (err) {
        this.sessions.delete(roomId);
        doc.off("update", broadcast);
        awareness.destroy();
        throw err;
      }
    }

    return session;
  }

  private onMessage(ws: ClientSocket, session: RoomSession, message: Uint8Array) {
    const decoder = decoding.createDecoder(message);
    const encoder = encoding.createEncoder();
    const type = decoding.readVarUint(decoder);

    switch (type) {
      case messageSync: {
        if (ws.role === "viewer") {
          if (decoding.readVarUint(decoder) !== syncProtocol.messageYjsSyncStep1) return;
          encoding.writeVarUint(encoder, messageSync);
          syncProtocol.readSyncStep1(decoder, encoder, session.doc);
          ws.send(encoding.toUint8Array(encoder));
          break;
        }
        encoding.writeVarUint(encoder, messageSync);
        // Dispatches step1/step2/update internally and replies as needed.
        syncProtocol.readSyncMessage(decoder, encoder, session.doc, ws);
        if (encoding.length(encoder) > 1) ws.send(encoding.toUint8Array(encoder));
        break;
      }
      case messageQueryAwareness: {
        ws.send(encodeAwareness(session.awareness));
        break;
      }
      case messageAwareness: {
        awarenessProtocol.applyAwarenessUpdate(
          session.awareness,
          decoding.readVarUint8Array(decoder),
          ws,
        );
        break;
      }
      default:
        break;
    }
  }

  private reject(socket: Duplex, code: 401 | 503) {
    if (socket.destroyed) return;
    const status = code === 401 ? "Unauthorized" : "Service Unavailable";
    socket.write(`HTTP/1.1 ${code} ${status}\r\n\r\n`);
    socket.destroy();
  }
}


function encodeSyncStep1(doc: Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, messageSync);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

function encodeSyncUpdate(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, messageSync);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

function encodeAwareness(awareness: Awareness, clients?: number[]): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, messageAwareness);
  const ids = clients ?? [...awareness.getStates().keys()];
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, ids),
  );
  return encoding.toUint8Array(encoder);
}

function toBytes(data: Buffer | ArrayBuffer | Buffer[]): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  return new Uint8Array(data as ArrayBuffer);
}
