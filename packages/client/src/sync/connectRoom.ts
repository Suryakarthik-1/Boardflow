import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { WebsocketProvider } from "y-websocket";
import { bindPresence } from "./bindPresence";
import {
  createTLStore,
  loadSnapshot,
  type TLRecord,
  type TLStore,
  type TLStoreSnapshot,
} from "tldraw";
import {
  bindStoreToYjs,
  DOCUMENT_KEY,
  SCHEMA_KEY,
  STORE_KEY,
} from "./bindStoreToYjs";

export interface RoomSyncOptions {
  roomId: string;
  token: string;
  name: string;
  /** Absolute ws:// or wss:// base URL of the sync server (e.g. `ws://host/ws`). */
  serverUrl: string;
}

export interface RoomSync {
  store: TLStore;
  ydoc: Y.Doc;
  provider: WebsocketProvider;
  awareness: WebsocketProvider["awareness"];
  cleanup: () => void;
}

/**
 * Wire a room's Yjs document to a tldraw store, in order:
 *
 * 1. Load any locally persisted edits from IndexedDB (offline-first).
 * 2. Connect to the sync server, waiting for its canonical map on a first join.
 * 3. Reconcile the store and bind live sync in both directions.
 */
export async function connectRoomSync(opts: RoomSyncOptions): Promise<RoomSync> {
  const { roomId, token, name, serverUrl } = opts;
  if (!roomId || !token) throw new Error("Open this board from a valid share link.");

  const ydoc = new Y.Doc();

  // Pre-fix caches can contain a competing map. Keep them intact for recovery.
  const indexeddb = new IndexeddbPersistence(`boardflow:v2:${roomId}:${token}`, ydoc);
  await indexeddb.whenSynced;

  const provider = new WebsocketProvider(serverUrl, roomId, ydoc, {
    params: { room: roomId, token, name },
    connect: true,
    disableBc: true,
  });

  let store: TLStore;
  let unbind: () => void;
  try {
    if (!ydoc.getMap(DOCUMENT_KEY).has(STORE_KEY)) await waitForInitialSync(provider);
    store = createTLStore();
    reconcile(store, ydoc);
    unbind = bindStoreToYjs(store, ydoc);
  } catch (error) {
    provider.destroy();
    ydoc.destroy();
    throw error;
  }

  const user = {
    id: presenceId(),
    name,
    color: presenceColor(name),
  };
  provider.awareness.setLocalState(user);
  const unbindPresence = bindPresence(store, provider.awareness, user);

  return {
    store,
    ydoc,
    provider,
    awareness: provider.awareness,
    cleanup: () => {
      unbindPresence();
      unbind();
      provider.destroy();
      ydoc.destroy();
    },
  };
}

function waitForInitialSync(provider: WebsocketProvider): Promise<void> {
  if (provider.synced) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      provider.off("sync", onSync);
      reject(new Error("Could not reach the board. Check your connection and share link."));
    }, 8000);
    function onSync(synced: boolean) {
      if (!synced) return;
      clearTimeout(timer);
      provider.off("sync", onSync);
      resolve();
    }
    provider.on("sync", onSync);
  });
}

function reconcile(store: TLStore, ydoc: Y.Doc): void {
  const document = ydoc.getMap(DOCUMENT_KEY);

  const storeMap = document.get(STORE_KEY) as Y.Map<TLRecord> | undefined;
  if (!storeMap) throw new Error("The server did not initialize this board.");

  let schemaStr = document.get(SCHEMA_KEY) as string | undefined;
  if (!schemaStr) {
    // `store.schema.serialize()` is what `getStoreSnapshot` uses internally;
    // `getSnapshot(store)` would throw ("Session state is not ready yet")
    // because this bare store has no Editor-initialized session state yet.
    schemaStr = JSON.stringify(store.schema.serialize());
    document.set(SCHEMA_KEY, schemaStr);
  }

  const records = Object.fromEntries(storeMap.entries()) as TLStoreSnapshot["store"];
  if (Object.keys(records).length === 0) {
    store.loadStoreSnapshot({ store: records, schema: JSON.parse(schemaStr) });
    ydoc.transact(() => {
      for (const record of Object.values(store.serialize("document"))) storeMap.set(record.id, record);
    });
    return;
  }

  loadSnapshot(store, {
    store: records,
    schema: JSON.parse(schemaStr) as TLStoreSnapshot["schema"],
  });
}

const PALETTE = [
  "#62D6A0",
  "#3FB98A",
  "#0E5C49",
  "#F5B301",
  "#E4572E",
  "#5B8DEF",
  "#A85BD1",
];

function presenceColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length]!;
}

/** Stable per-browser id so a user keeps the same presence across reloads. */
function presenceId(): string {
  const KEY = "boardflow:presence:id";
  const existing = localStorage.getItem(KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(KEY, id);
  return id;
}
