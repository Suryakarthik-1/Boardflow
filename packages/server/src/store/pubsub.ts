import { EventEmitter } from "node:events";
import Redis from "ioredis";
import type { Config } from "../config.js";

/**
 * Pub/Sub seam for multi-instance fan-out.
 *
 * A single sync-server instance can broadcast Yjs updates to its own sockets
 * directly. To scale horizontally, every instance publishes each update to
 * Redis and subscribes to the channel to re-broadcast to its local sockets —
 * so a client connected to instance A still sees edits from a client on
 * instance B.
 */

export interface PubSub {
  publish(channel: string, message: Uint8Array): Promise<void>;
  subscribe(
    channel: string,
    handler: (message: Uint8Array) => void,
    onReconnect?: () => Promise<void>,
  ): Promise<void>;
  unsubscribe(channel: string): Promise<void>;
  close(): Promise<void>;
}

/** In-process implementation — the single-instance / local-dev default. */
export class InMemoryPubSub implements PubSub {
  private emitter = new EventEmitter();

  async publish(channel: string, message: Uint8Array) {
    this.emitter.emit(channel, message);
  }

  async subscribe(
    channel: string,
    handler: (message: Uint8Array) => void,
  ) {
    this.emitter.on(channel, handler);
  }

  async unsubscribe(channel: string) {
    this.emitter.removeAllListeners(channel);
  }

  async close() {
    this.emitter.removeAllListeners();
  }
}

/** Redis (Upstash-compatible, via `ioredis`) implementation. */
export class RedisPubSub implements PubSub {
  private publisher?: Redis;
  private subscriber?: Redis;
  private handlers = new Map<string, { message: (bytes: Uint8Array) => void; reconnect?: () => Promise<void> }>();

  constructor(private readonly url: string, private readonly namespace = "boardflow") {}

  private ensure() {
    // ioredis needs separate connections for publish and subscribe.
    if (this.subscriber) return;
    this.publisher = new Redis(this.url, { maxRetriesPerRequest: 2 });
    this.subscriber = new Redis(this.url, { autoResubscribe: false, maxRetriesPerRequest: 2 });
    for (const client of [this.publisher, this.subscriber]) client.on("error", (err) => console.error("Redis connection error:", err.message));
    this.subscriber.on("messageBuffer", (channel, bytes) => this.handlers.get(channel.toString())?.message(bytes));
    this.subscriber.on("ready", () => {
      for (const [channel, handler] of this.handlers) {
        void this.subscriber!.subscribe(channel).then(handler.reconnect).catch((err) => console.error("Redis resubscribe failed:", err));
      }
    });
  }

  async publish(channel: string, message: Uint8Array) {
    this.ensure();
    await this.publisher!.publish(`${this.namespace}:${channel}`, Buffer.from(message));
  }

  async subscribe(
    channel: string,
    handler: (message: Uint8Array) => void,
    onReconnect?: () => Promise<void>,
  ) {
    this.ensure();
    const key = `${this.namespace}:${channel}`;
    this.handlers.set(key, { message: handler, reconnect: onReconnect });
    try { await this.subscriber!.subscribe(key); }
    catch (err) { this.handlers.delete(key); throw err; }
  }

  async unsubscribe(channel: string) {
    const key = `${this.namespace}:${channel}`;
    this.handlers.delete(key);
    await this.subscriber?.unsubscribe(key);
  }

  async close() {
    this.handlers.clear();
    this.publisher?.disconnect();
    this.subscriber?.disconnect();
  }
}

export function createPubSub(config: Config): PubSub {
  return config.REDIS_URL
    ? new RedisPubSub(config.REDIS_URL, `boardflow:${config.MONGODB_DB}`)
    : new InMemoryPubSub();
}
