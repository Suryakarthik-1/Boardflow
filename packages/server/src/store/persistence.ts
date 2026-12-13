import { MongoClient, Db, Collection, Binary } from "mongodb";
import type { RoomMeta, Role, Snapshot } from "@boardflow/shared";
import type { Config } from "../config.js";

/**
 * A room's durable state = its metadata + a Yjs *update log* + snapshots.
 *
 * Yjs documents are replicated as append-only binary updates. Persisting the
 * log means a fresh client can rebuild any room's document from scratch by
 * applying every update in order. Snapshots are full documents we stash to
 * implement version history / restore without replaying the entire log.
 */

export interface StoredRoom extends RoomMeta {
  shareToken: string;
  role: Role;
}

export interface Persistence {
  connect(): Promise<void>;
  disconnect(): Promise<void>;

  createRoom(room: StoredRoom): Promise<void>;
  getRoom(id: string): Promise<StoredRoom | null>;
  listRooms(): Promise<StoredRoom[]>;
  ensureSeed(roomId: string, update: Uint8Array): Promise<Uint8Array>;

  appendUpdate(roomId: string, update: Uint8Array): Promise<void>;
  loadUpdates(roomId: string): Promise<Uint8Array[]>;

  saveSnapshot(snapshot: Snapshot, doc: Uint8Array): Promise<void>;
  listSnapshots(roomId: string): Promise<Snapshot[]>;
  loadSnapshot(roomId: string, snapshotId: string): Promise<Uint8Array | null>;
}

/** In-memory implementation — the local-dev / test default (zero credentials). */
export class InMemoryPersistence implements Persistence {
  private rooms = new Map<string, StoredRoom>();
  private updates = new Map<string, Uint8Array[]>();
  private seeds = new Map<string, Uint8Array>();
  private snapshots = new Map<string, { meta: Snapshot; doc: Uint8Array }>();

  async connect() {}
  async disconnect() {}

  async createRoom(room: StoredRoom) {
    this.rooms.set(room.id, room);
    this.updates.set(room.id, []);
  }

  async getRoom(id: string) {
    return this.rooms.get(id) ?? null;
  }

  async listRooms() {
    return [...this.rooms.values()];
  }

  async ensureSeed(roomId: string, update: Uint8Array) {
    if (!this.seeds.has(roomId)) this.seeds.set(roomId, update);
    return this.seeds.get(roomId)!;
  }

  async appendUpdate(roomId: string, update: Uint8Array) {
    const list = this.updates.get(roomId);
    if (!list) throw new Error(`unknown room: ${roomId}`);
    list.push(update);
  }

  async loadUpdates(roomId: string) {
    const seed = this.seeds.get(roomId);
    return [...(seed ? [seed] : []), ...(this.updates.get(roomId) ?? [])];
  }

  async saveSnapshot(snapshot: Snapshot, doc: Uint8Array) {
    this.snapshots.set(snapshot.id, { meta: snapshot, doc });
  }

  async listSnapshots(roomId: string) {
    return [...this.snapshots.values()]
      .map((s) => s.meta)
      .filter((s) => s.roomId === roomId);
  }

  async loadSnapshot(roomId: string, snapshotId: string) {
    const snapshot = this.snapshots.get(snapshotId);
    return snapshot?.meta.roomId === roomId ? snapshot.doc : null;
  }
}

/**
 * MongoDB Atlas implementation. Wire it via `MONGODB_URI`; otherwise the
 * server uses `InMemoryPersistence`.
 */
export class MongoPersistence implements Persistence {
  private client?: MongoClient;
  private db?: Db;
  private roomsCol?: Collection<StoredRoom & { seed?: Binary }>;
  private updatesCol?: Collection<{ roomId: string; update: Binary }>;
  private snapshotsCol?: Collection<{ meta: Snapshot; doc: Binary }>;

  constructor(private readonly uri: string, private readonly dbName: string) {}

  async connect() {
    this.client = new MongoClient(this.uri);
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    this.roomsCol = this.db.collection("rooms");
    this.updatesCol = this.db.collection("updates");
    this.snapshotsCol = this.db.collection("snapshots");

    await this.roomsCol.createIndex({ id: 1 }, { unique: true });
    await this.updatesCol.createIndex({ roomId: 1, _id: 1 });
    await this.snapshotsCol.createIndex({ "meta.roomId": 1 });
  }

  async disconnect() {
    await this.client?.close();
  }

  async createRoom(room: StoredRoom) {
    await this.roomsCol!.insertOne(room);
  }

  async getRoom(id: string) {
    return (await this.roomsCol!.findOne({ id })) ?? null;
  }

  async listRooms() {
    return this.roomsCol!.find({}).toArray();
  }

  async ensureSeed(roomId: string, update: Uint8Array) {
    await this.roomsCol!.updateOne({ id: roomId, seed: { $exists: false } }, { $set: { seed: toBinary(update) } });
    const stored = await this.roomsCol!.findOne({ id: roomId });
    if (!stored?.seed) throw new Error("Room seed was not stored.");
    return fromBinary(stored.seed);
  }

  async appendUpdate(roomId: string, update: Uint8Array) {
    await this.updatesCol!.insertOne({ roomId, update: toBinary(update) });
  }

  async loadUpdates(roomId: string) {
    const [room, rows] = await Promise.all([
      this.roomsCol!.findOne({ id: roomId }),
      this.updatesCol!.find({ roomId }).sort({ _id: 1 }).toArray(),
    ]);
    return [...(room?.seed ? [fromBinary(room.seed)] : []), ...rows.map((r) => fromBinary(r.update))];
  }

  async saveSnapshot(snapshot: Snapshot, doc: Uint8Array) {
    await this.snapshotsCol!.insertOne({ meta: snapshot, doc: toBinary(doc) });
  }

  async listSnapshots(roomId: string) {
    const rows = await this.snapshotsCol!
      .find({ "meta.roomId": roomId })
      .sort({ "meta.createdAt": -1 })
      .toArray();
    return rows.map((r) => r.meta);
  }

  async loadSnapshot(roomId: string, snapshotId: string) {
    const row = await this.snapshotsCol!.findOne({ "meta.roomId": roomId, "meta.id": snapshotId });
    return row ? fromBinary(row.doc) : null;
  }
}

function toBinary(bytes: Uint8Array): Binary {
  return new Binary(Buffer.from(bytes));
}

function fromBinary(binary: Binary): Uint8Array {
  return binary.value();
}

export function createPersistence(config: Config): Persistence {
  return config.MONGODB_URI
    ? new MongoPersistence(config.MONGODB_URI, config.MONGODB_DB)
    : new InMemoryPersistence();
}
