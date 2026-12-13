import { applyUpdate, encodeStateAsUpdate, Doc, Map as YMap } from "yjs";
import { nanoid } from "nanoid";
import type { Role, Snapshot } from "@boardflow/shared";
import type { Persistence, StoredRoom } from "../store/persistence.js";
import type { PubSub } from "../store/pubsub.js";

const REPLAY = Symbol("stored or relayed update");

/**
 * A live room = its metadata + an in-memory Yjs document.
 */
export interface Room {
  id: string;
  name: string;
  shareToken: string;
  /** Role granted by `shareToken` (a link can be editor or viewer). */
  role: Role;
  doc: Doc;
}

/**
 * Loads rooms from persistence and holds their live Yjs documents.
 *
 * Every change to a room's document is appended to the durable update log as
 * it happens, so the document can be rebuilt from scratch by any fresh client
 * (or a restarted server) by replaying the log in order.
 */
export class RoomManager {
  private rooms = new Map<string, Room>();
  private loading = new Map<string, Promise<Room | null>>();
  private pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly persistence: Persistence, private readonly pubsub?: PubSub) {}

  async createRoom(name: string, createdBy: string): Promise<StoredRoom> {
    const stored: StoredRoom = {
      id: nanoid(12),
      name,
      createdAt: new Date().toISOString(),
      createdBy,
      shareToken: nanoid(32),
      role: "editor",
    };
    await this.persistence.createRoom(stored);
    await this.getRoom(stored.id);
    return stored;
  }

  async getRoom(id: string): Promise<Room | null> {
    const cached = this.rooms.get(id);
    if (cached) return cached;
    const pending = this.loading.get(id);
    if (pending) return pending;
    const load = this.loadRoom(id);
    this.loading.set(id, load);
    try { return await load; }
    finally { this.loading.delete(id); }
  }

  private async loadRoom(id: string): Promise<Room | null> {
    const stored = await this.persistence.getRoom(id);
    if (!stored) return null;

    const doc = new Doc();
    const channel = `document:${id}`;
    try {
      // Subscribe before reading Mongo so an edit cannot fall in the gap between them.
      await this.pubsub?.subscribe(channel, (update) => applyUpdate(doc, update, REPLAY), () => this.replay(id, doc));
      await this.replay(id, doc);
      if (!doc.getMap("document").has("store")) {
        const seed = new Doc();
        seed.getMap("document").set("store", new YMap());
        try {
          const bytes = await this.persistence.ensureSeed(id, encodeStateAsUpdate(seed));
          applyUpdate(doc, bytes, REPLAY);
        } finally { seed.destroy(); }
      }
    } catch (error) {
      await this.pubsub?.unsubscribe(channel).catch(() => {});
      doc.destroy();
      throw error;
    }

    const room = this.wire(
      stored.id,
      stored.name,
      stored.shareToken,
      stored.role,
      doc,
    );
    this.rooms.set(id, room);
    return room;
  }

  async authenticate(roomId: string, token: string): Promise<Role | null> {
    const room = this.rooms.get(roomId) ?? await this.persistence.getRoom(roomId);
    return room && room.shareToken === token ? room.role : null;
  }

  private async replay(id: string, doc: Doc) {
    for (const update of await this.persistence.loadUpdates(id)) applyUpdate(doc, update, REPLAY);
  }

  async flush() {
    await Promise.allSettled(this.pendingWrites.values());
  }

  // -------------------------------------------------------------------------
  // Snapshots (version history)
  // -------------------------------------------------------------------------

  /** Capture the room's full document state as a restorable snapshot. */
  async createSnapshot(roomId: string, label?: string): Promise<Snapshot | null> {
    const room = await this.getRoom(roomId);
    if (!room) return null;
    await this.pendingWrites.get(roomId);
    if (this.pubsub) await this.replay(roomId, room.doc);
    const records = room.doc.getMap("document").get("store") as YMap<{ typeName?: string }> | undefined;

    const snapshot: Snapshot = {
      id: nanoid(12),
      roomId,
      createdAt: new Date().toISOString(),
      label,
      objectCount: records ? [...records.values()].filter((record) => record?.typeName === "shape").length : 0,
    };
    // `encodeStateAsUpdate` serializes the whole document into a single update
    // that reconstructs it when applied to a fresh doc — exactly what restore
    // needs, and independent of the incremental update log.
    await this.persistence.saveSnapshot(snapshot, encodeStateAsUpdate(room.doc));
    return snapshot;
  }

  async listSnapshots(roomId: string): Promise<Snapshot[]> {
    return this.persistence.listSnapshots(roomId);
  }

  async loadSnapshot(roomId: string, snapshotId: string): Promise<Uint8Array | null> {
    return this.persistence.loadSnapshot(roomId, snapshotId);
  }

  /** Attach the persistence hook; the update fires for every change we apply. */
  private wire(
    id: string,
    name: string,
    shareToken: string,
    role: Role,
    doc: Doc,
  ): Room {
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === REPLAY) return;
      const previous = this.pendingWrites.get(id);
      const write = (previous?.catch(() => {}) ?? Promise.resolve()).then(() => this.persistence.appendUpdate(id, update));
      this.pendingWrites.set(id, write);
      void write.then(() => this.pubsub?.publish(`document:${id}`, update))
        .catch((error) => console.error("Board update write or relay failed:", error))
        .finally(() => { if (this.pendingWrites.get(id) === write) this.pendingWrites.delete(id); });
    });
    return { id, name, shareToken, role, doc };
  }
}
