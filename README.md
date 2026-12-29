# Boardflow

![Boardflow demo: two guests share a canvas, preview an AI-generated sticky note, and see it sync after insertion.](docs/boardflow-demo.gif)

<p align="center">
  <img alt="Node 22.12+" src="https://img.shields.io/badge/node-22.12%2B-brightgreen">
  <img alt="TypeScript" src="https://img.shields.io/badge/typescript-5.7-blue">
  <img alt="CRDT" src="https://img.shields.io/badge/sync-Yjs%20CRDT-blueviolet">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-green">
</p>

An AI-powered collaborative whiteboard platform built for real-time multiplayer creation, offline-resilient sync, and intelligent canvas reasoning.

Boardflow works with structured shapes, notes, and arrows rather than screenshots. Yjs merges edits to different records, IndexedDB keeps local changes during connection drops, and MongoDB plus Redis lets guests collaborate across server instances.

---

## Table of contents

- [Screenshots and working examples](#screenshots-and-working-examples)
- [Features](#features)
- [Multiplayer & Sync Architecture](#multiplayer--sync-architecture)
- [Try multiplayer in 30 seconds](#try-multiplayer-in-30-seconds)
- [Quick start](#quick-start)
- [Repository layout](#repository-layout)
- [Wire protocol & Shared contracts](#wire-protocol--shared-contracts)
- [API Reference](#api-reference)
  - [Rooms API](#rooms-api)
  - [AI Endpoints](#ai-endpoints)
  - [Snapshots & Version History](#snapshots--version-history)
  - [WebSocket Sync Protocol](#websocket-sync-protocol)
- [AI Engine (Canvas-native reasoning)](#ai-engine-canvas-native-reasoning)
- [Storage & Horizontal Scale-out](#storage--horizontal-scale-out)
- [Key design decisions](#key-design-decisions)
- [Tech stack](#tech-stack)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Testing](#testing)
- [Status & Roadmap](#status--roadmap)
- [License & Author](#license--author)

---

## Screenshots and working examples

These were captured from a local Boardflow instance using a sample website launch board. Follow the [quick start](#quick-start) to try them. The AI example uses the default local mock provider, so no API key is needed.

### Start a board

Open `http://localhost:5173` and click **Start a board** for a blank, shareable board. Click **Try the sample** to edit the website launch workshop without creating a room. Sample edits are local and reset on reload.

![The Boardflow home page with a workshop preview and separate actions for a new board and the sample.](docs/screenshots/landing.webp)

![The editable website launch sample with six notes organized into Questions, Decisions and Next steps.](docs/screenshots/workshop-sample.webp)

### Edit together

Click **Share** and open the copied link in a private window. Add a sticky note that says `Test signup on a phone` in one window. It appears on the other board without a refresh. The initials beside **Share** show who is connected.

![A shared Boardflow canvas showing the synced sticky note and two connected guests.](docs/screenshots/shared-board.webp)

### Extract tasks and restore a version

| Canvas AI | Version history |
| --- | --- |
| Open **AI**, choose **Extract tasks**, then click **Run AI**. The mock provider lists `Test signup on a phone` as a task. | In **History**, save a version named `Before launch review`. Draw a rectangle, then restore that version and confirm. The rectangle disappears in both windows; the original note stays. |
| ![Canvas AI listing a task extracted from the sticky note.](docs/screenshots/canvas-ai.webp) | ![Version history asking for confirmation before restoring a named checkpoint.](docs/screenshots/version-history.webp) |

## Features

### Multiplayer & Collaboration

- **Infinite canvas** powered by **tldraw 3**: sticky notes, rich text, geometric shapes, directional arrows with anchor bindings, and frames.
- **CRDT sync** via **Yjs**: edits to different records merge independently; concurrent changes to the same record resolve to one value.
- **Offline-first architecture**: offline edits persist locally in IndexedDB (`y-indexeddb`) and automatically converge with peers upon reconnection.
- **Multiplayer presence**: guest badges, live cursors, and selections on the current page, including across Redis-connected replicas.
- **Comment threads**: pin a comment to a selected shape or the center of the view. Guests can reply, resolve, and reopen threads. History restores canvas records without rewinding the discussion.
- **Board search**: find text on the current page and jump to a result. The default is local keyword scoring; configure an embedding provider to search by meaning.
- **Instant guest access**: no sign-ups; anyone with a board link can edit and run its AI tools. Treat the link like a password.
- **Point-in-time snapshots**: open **History** to save a named version or restore a previous one. Restore is an undoable shared edit, not a rewind of the Yjs log; later offline edits can still merge in.

### Canvas-Native AI

Open **AI** in the board toolbar to summarize the current page, explain a diagram, build a roadmap, extract tasks, or generate shapes. Only an explicit **Run AI** action sends the page’s shape text, geometry and connections to the configured provider. Generated shapes are previewed before you insert them. With no credentials, the default mock provider runs locally and makes no external AI requests.

| Feature | Description | Output |
| --- | --- | --- |
| `roadmap` | Aggregates sticky notes and tasks into a phased, milestone-driven roadmap. | Structured JSON with milestones, item linkages, and descriptions. |
| `explain` | Analyzes connected system diagrams, flowcharts, or architecture layouts. | Clean, structured Markdown technical explanation. |
| `generate` | Synthesizes ideas into brand new canvas nodes, shapes, and arrow connections. | New nodes and edges inserted directly into the shared CRDT document. |
| `summary` | Generates an executive summary of the entire canvas content and topics. | Structured summary with key bullet points. |
| `tasks` | Scans the board for action items, deliverables, and assignments. | Prioritized task list with dependencies. |

---

## Multiplayer & Sync Architecture

```
                  ┌──────────────────────────────────────────────────┐
                  │                 Browser Client A                 │
                  │  ┌──────────────┐     bindStoreToYjs             │
                  │  │ tldraw store │ ◄──────────────────► Y.Doc     │
                  │  └──────────────┘                       │        │
                  │         ▲                               │        │
                  │   User Strokes                    IndexedDB      │
                  │                                (Offline Cache)   │
                  └─────────┬───────────────────────────────┬────────┘
                            │                               │
                      WebSocket (/ws)                 WebsocketProvider
                            │                               │
                            ▼                               ▼
  ┌────────────────────────────────────────────────────────────────────────┐
  │                           Fastify Sync Server                          │
  │                                                                        │
  │   1. Authenticate shareToken on WebSocket upgrade                      │
  │   2. Symmetric handshake: exchange state vectors (Sync Step 1 & 2)     │
  │   3. Live broadcast: fan out Yjs updates to room peers                 │
  │   4. Append to durable Update Log (Persistence seam)                   │
  └────────────────────────────┬───────────────────────────────────────────┘
                               │
                      PUBSUB_ORIGIN loop break
                               │
                               ▼
  ┌────────────────────────────────────────────────────────────────────────┐
  │                   Redis Pub/Sub (Multi-Instance Fan-Out)               │
  │           Enables peers on different server nodes to sync live         │
  └────────────────────────────┬───────────────────────────────────────────┘
                               │
                               ▼
                  ┌────────────────────────┐
                  │    Browser Client B    │
                  │ (Receives & Converges) │
                  └────────────────────────┘
```

### The tldraw ↔ Yjs Two-Way Binding (`bindStoreToYjs`)

The tldraw store is mapped to a Yjs document structured as:

- `document (Y.Map)`:
  - `store (Y.Map<recordId, TLRecord>)`: contains all document-scoped records (shapes, pages, assets, bindings).
  - `schema (string)`: serialized schema used to migrate records on load.
- `session` (camera position, viewport, tool selection) and `presence` (ephemeral cursors) are kept out of durable sync to preserve per-user autonomy.
- **Echo-loop prevention**: local changes filter on `{ source: "user", scope: "document" }`, while remote incoming updates apply via `store.mergeRemoteChanges()`.
- **First join**: the server persists the shared record map before a fresh client can edit. When upgrading, reload any old editor tabs. Older browser caches are left intact but are not replayed automatically; only edits already synced to the server carry over.

---

## Try multiplayer in 30 seconds

1. Clone and install dependencies:
   ```bash
   git clone https://github.com/Suryakarthik-1/Boardflow.git
   cd Boardflow
   npm install
   ```
2. Start both server and client:
   ```bash
   npm run dev
   ```
3. Open `http://localhost:5173` in your browser and click **"Start a board"**.
4. Copy the URL (`/canvas/<roomId>?token=…&name=…`) and paste it into a second browser window or an Incognito tab.
5. Draw in one window — watch strokes and sticky notes converge instantly in the second window.
6. Open browser DevTools, switch to **Offline** mode in Network tab, draw a shape, then switch back to **Online** — watch the offline edit replay and merge cleanly.

---

## Quick start

### Prerequisites

- **Node.js**: 22.12+ (22.x), 24.x, or 26+
- **npm**: ≥ 10.0.0

```bash
# Clone repository
git clone https://github.com/Suryakarthik-1/Boardflow.git
cd Boardflow

# Install all workspace dependencies
npm install

# (Optional) Configure environment variables; runs in mock mode by default
cp .env.example packages/server/.env

# Launch development environment (Vite client on :5173 + Fastify server on :8080)
npm run dev
```

### Essential CLI Commands

```bash
npm run dev          # Run client and server concurrently with live reload
npm run build        # Build all packages (shared, server, client)
npm run typecheck    # Run tsc --noEmit across all workspaces
npm test             # Run unit test suite via Vitest
npm run test:e2e     # Run Playwright E2E browser tests
```

---

## Repository layout

Monorepo powered by npm workspaces:

```
Boardflow/
├── packages/
│   ├── shared/                       # Wire protocol contracts (Source of Truth)
│   │   └── src/index.ts              # Zod schemas: rooms, presence, canvas, AI, snapshots
│   │
│   ├── server/                       # Fastify API, Sync Server, and AI Orchestration
│   │   ├── src/
│   │   │   ├── index.ts              # Fastify bootstrap + raw ws upgrade handler
│   │   │   ├── config.ts             # Boot-time zod environment validator
│   │   │   ├── routes/
│   │   │   │   ├── rooms.ts          # Room creation & metadata endpoints
│   │   │   │   ├── ai.ts             # Stateless AI pipeline endpoint
│   │   │   │   └── snapshots.ts      # Version history & binary snapshot recovery
│   │   │   ├── ws/
│   │   │   │   ├── sync-server.ts    # y-protocols WebSocket server & token auth
│   │   │   │   └── rooms.ts          # RoomManager: live Y.Doc instances + update logs
│   │   │   ├── store/
│   │   │   │   ├── persistence.ts    # InMemoryPersistence | MongoPersistence
│   │   │   │   └── pubsub.ts         # InMemoryPubSub | RedisPubSub
│   │   │   └── ai/
│   │   │       ├── orchestrator.ts   # Prompt builders & Zod response validators
│   │   │       └── provider.ts       # DeepSeek / OpenAI / Deterministic Mock
│   │
│   └── client/                       # React 19 Frontend + tldraw Canvas
│       ├── src/
│       │   ├── sync/
│       │   │   ├── bindStoreToYjs.ts # tldraw store ↔ Yjs CRDT synchronizer
│       │   │   ├── connectRoom.ts    # IndexedDB → schema reconcile → WS connect
│       │   │   └── useRoomSync.ts    # Lifecycle React hook
│       │   ├── landing/              # Home page and start-a-board flow
│       │   ├── api.ts                # REST client wrappers
│       │   ├── Editor.tsx            # Full-screen collaborative canvas mount
│       │   └── main.tsx              # Router & application entry
```

---

## Wire protocol & Shared contracts

All communication is strictly typed via `@boardflow/shared`. Both client and server import raw TypeScript directly with zero compilation drift.

### The `CanvasObject` Schema

When AI features are triggered, canvas shapes are projected into this schema:

```ts
export const CanvasObjectSchema = z.object({
  id: z.string(),
  type: z.string(),              // "note" | "text" | "geo" | "arrow" | "frame"
  text: z.string().optional(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  from: z.string().optional(),   // Arrow origin shape ID
  to: z.string().optional(),     // Arrow target shape ID
  label: z.string().optional(),  // Arrow text label
});
```

---

## API Reference

### Rooms API

| Method | Endpoint | Request Body | Response | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rooms` | `{ name: string, guestName: string }` | `{ room, shareToken, role }` | Creates a new canvas room with an authentication share token. |
| `GET` | `/api/rooms/:id` | — | `{ id: string, name: string }` | Fetches room metadata. Returns 404 if not found. |

### AI Endpoints

AI and snapshot requests require `Authorization: Bearer <shareToken>` for the room in the path.

| Method | Endpoint | Request Body | Response | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rooms/:roomId/ai` | `{ feature, prompt?, canvas, selection? }` | `AIResult` (discriminated union) | Stateless AI feature execution. Result is validated before sending to client. |

### Snapshots & Version History

| Method | Endpoint | Request Body | Response | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rooms/:roomId/snapshots` | `{ label?: string }` | `SnapshotMeta` | Captures a point-in-time Yjs binary state snapshot. |
| `GET` | `/api/rooms/:roomId/snapshots` | — | `{ snapshots: SnapshotMeta[] }` | Lists all captured snapshots for the room. |
| `GET` | `/api/rooms/:roomId/snapshots/:snapshotId` | — | `application/octet-stream` | Downloads the binary Yjs snapshot for rollback. |

### Board search

**Search** ranks the current page’s text shapes and lets you jump to a match. It accepts up to 120 text shapes per page. Results reflect the live page at search time; there is no background or cross-board index.

With `EMBEDDING_PROVIDER=openai-compatible`, the server sends the query and text to the provider’s `/embeddings` endpoint and ranks matches by cosine similarity. Set `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL`, and `EMBEDDING_API_KEY` as needed; by default the endpoint is OpenAI and the key falls back to `OPENAI_API_KEY`. Each search is explicit. The provider receives text, not screenshots, comments, or room credentials.

### WebSocket Sync Protocol

- **Endpoint**: `/ws/<roomId>?room=<roomId>&token=<shareToken>&name=<guestName>`
- **Authentication**: Token is verified **before** HTTP upgrade completes; invalid tokens receive `401 Unauthorized`.
- **Wire Format**: Binary messages following `y-protocols/sync` (step 1, step 2, update) and `y-protocols/awareness`.

---

## AI Engine (Canvas-native reasoning)

```
Client Canvas ──► Project to CanvasObject[] ──► HTTP POST /api/rooms/:id/ai
                                                         │
                                                         ▼
                                                buildPrompt(feature)
                                                         │
                                                         ▼
                                                LLMProvider.complete
                                            (DeepSeek / OpenAI / Mock)
                                                         │
                                                         ▼
                                                extractJSON(response)
                                                         │
                                                         ▼
                                                Zod Schema Validation
                                                         │
                                                         ▼
Canvas Editor ◄── Apply Yjs Transaction ◄─────── Validated Result
```

Supported LLM Backends:
- **DeepSeek** (`deepseek-flash`): V4.1 Flash through Chat Completions in JSON mode.
- **OpenAI** (`gpt-6.3-astra`): OpenAI Responses API with response storage disabled. Set `OPENAI_MODEL=gpt-6.2-sol` for a lower-cost alternative.
- **Mock Provider**: Deterministic local generator for zero-cost development and automated testing.

Model defaults were checked against the [OpenAI changelog](https://developers.openai.com/api/docs/changelog) and [DeepSeek changelog](https://api-docs.deepseek.com/updates/). Existing deployments that explicitly set a model keep that override. If a provider is enabled, Canvas AI sends the requested operation and board context to it; the local sample never calls a model.

---

## Storage & Horizontal Scale-out

Boardflow is designed to run with **zero external dependencies** out of the box, then transition seamlessly to production infrastructure using environment switches:

| Subsystem | Interface | Local Development (Default) | Production Scale |
| --- | --- | --- | --- |
| **Persistence** | `Persistence` | `InMemoryPersistence` | `MongoPersistence` (MongoDB Atlas) |
| **Pub/Sub** | `PubSub` | `InMemoryPubSub` | `RedisPubSub` (Upstash / Redis) |

Use the same `MONGODB_URI`, `MONGODB_DB`, and Redis TCP/TLS `REDIS_URL` on every replica. Redis relays both document updates and ephemeral presence. MongoDB stores the update log, the initial shared map, and saved versions. On Redis subscriber reconnect, replicas replay persisted changes to catch up. Without MongoDB, boards, comment threads, and saved versions live in memory and are lost on restart. Redis without MongoDB is rejected at startup.

---

## Key design decisions

1. **State-based CRDT (Yjs) over Operational Transformation (OT)**:
   OT requires a central sequencer to resolve concurrent operations. Yjs achieves deterministic eventual consistency without a single point of serialization, making offline sync effortless.
2. **Schema-First Monorepo**:
   Every data contract lives in `packages/shared`. TypeScript compilation errors catch breaking API changes at build time.
3. **Stateless AI with Client-Driven Application**:
   The AI service never mutates the database directly. It acts as an advisory engine returning validated schemas. The client applies the changes as a standard Yjs transaction, ensuring peer sync and undo/redo stacks remain intact.
4. **Resilient Offline IndexedDB Loading**:
   On canvas load, `IndexeddbPersistence.whenSynced` guarantees local state hydration before the WebSocket connection initiates, avoiding state clobbering.

---

## Tech stack

- **Frontend**: React 19, Vite 6, tldraw 3, Yjs, y-indexeddb, y-websocket, TypeScript 5.7
- **Backend**: Node.js, Fastify 5, ws 8, y-protocols, lib0, tsup
- **Databases**: MongoDB Atlas (documents), Upstash Redis (pub/sub)
- **AI Integrations**: DeepSeek API, OpenAI API
- **Testing**: Vitest, Playwright
- **Tooling**: npm workspaces, tsx, ESLint

---

## Configuration

Set environment variables in `packages/server/.env` (see `.env.example`):

```ini
# Server
PORT=8080
CLIENT_ORIGIN=http://localhost:5173

# Storage (Leave empty for in-memory)
MONGODB_URI=mongodb+srv://...
MONGODB_DB=boardflow

# Pub/Sub (Leave empty for in-memory)
REDIS_URL=redis://...

# AI Provider ("deepseek" | "openai" | "mock")
AI_PROVIDER=mock
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-flash
OPENAI_API_KEY=
OPENAI_MODEL=gpt-6.3-astra
```

---

## Testing

```bash
# Run all unit tests
npm test

# Run a specific test file
npx vitest run packages/server/src/ws/rooms.test.ts

# Run end-to-end tests
npx playwright install chromium firefox
npm run test:e2e

# Run against Fastify serving the production bundle instead of Vite
npm run build
BOARDFLOW_E2E_PRODUCTION=1 npm run test:e2e -- --workers=1
```

To exercise real cross-instance sync, start MongoDB and Redis (`docker compose up -d mongo redis`), build the app, then launch two servers in separate terminals:

```bash
PORT=18081 MONGODB_URI=mongodb://127.0.0.1:27017 MONGODB_DB=boardflow_test REDIS_URL=redis://127.0.0.1:6379 npm start
PORT=18082 MONGODB_URI=mongodb://127.0.0.1:27017 MONGODB_DB=boardflow_test REDIS_URL=redis://127.0.0.1:6379 npm start
```

```bash
BOARDFLOW_TEST_ORIGIN=http://127.0.0.1:18081 \
BOARDFLOW_PEER_ORIGIN=http://127.0.0.1:18082 \
npm run test:e2e -- --workers=1 e2e/multi-instance.spec.ts
```

---

## Deployment

GitHub Actions runs type checks, unit tests, a dependency audit, the production build, and Chromium/Firefox browser tests against two servers backed by MongoDB and Redis. To reproduce the browser job, start local test-only MongoDB and Redis (`docker compose up -d`), then run `npm run build && bash scripts/test-production.sh --workers=1` after installing the Playwright browsers. See [DESIGN.md](DESIGN.md) for the visual conventions.

The multi-stage Docker build serves the React frontend and WebSocket backend on one port. The container and hosting configurations use `/health`. The built image can run locally without credentials; hosted deployments require a provider account and are separate from local verification.

### Deploy on Render (Recommended, Free Tier)

1. Fork or push this repository to GitHub.
2. Sign in to [Render](https://render.com).
3. Click **New +** → **Blueprint**.
4. Connect `Suryakarthik-1/Boardflow` — Render will detect `render.yaml` automatically.
5. Click **Apply**. Your app will be live at `https://boardflow-xxxx.onrender.com`.

*(Alternatively: **New +** → **Web Service** → Select your repo → Choose **Docker** as the runtime).*

### Deploy on Railway

1. Sign in to [Railway](https://railway.app).
2. Click **New Project** → **Deploy from GitHub repo**.
3. Select `Boardflow` — Railway reads `Dockerfile` & `railway.json` and deploys automatically.
4. Under the service **Settings** → **Networking**, click **Generate Domain**.

### Deploy on DigitalOcean App Platform

The [.do/app.yaml](.do/app.yaml) spec provisions a single web service using the same Dockerfile as Render and Railway. It keeps the SPA, API and WebSocket on one HTTPS origin. DigitalOcean lists this instance size at **$5/month**, excluding external databases and AI usage. GitHub source authorization and a DigitalOcean billing account are required.

1. Install `doctl` and sign in to your DigitalOcean account. Review the spec, then run `doctl apps create --spec .do/app.yaml`.
2. In the service’s environment settings, set `MONGODB_URI` as a runtime secret before storing real boards. The default mock/demo setup without MongoDB loses board data on restart. Add a secret `REDIS_URL` only if you intentionally want to synchronize instances using the same MongoDB database and Redis endpoint.
3. Check `/health`, open a test board, and verify that a second browser can join and edit it. If this is a separate demo, use a different `MONGODB_DB` from your existing deployment; the spec does not migrate Render or Railway data.

`deploy_on_push` is off for this additional host; release a tested revision from the DigitalOcean dashboard. Existing Render and Railway configs are unchanged.

### Deploy via Docker locally or VPS

```bash
# Build the container
docker build -t boardflow .

# Run the container
docker run -p 8080:8080 \
  -e AI_PROVIDER=mock \
  boardflow
```
Visit `http://localhost:8080` to access the production app.

---

## Status & Roadmap

- [x] Shared wire contracts (`@boardflow/shared`)
- [x] Fastify API & WebSocket sync server
- [x] tldraw 3 ↔ Yjs real-time multiplayer binding
- [x] Offline-first synchronization with IndexedDB
- [x] Named snapshot versioning & binary restoration
- [x] Multi-instance Redis sync with shared MongoDB
- [x] 5 canvas-native AI features (roadmap, explain, generate, summary, tasks)
- [x] Product landing page with a sample workshop board
- [x] Docker runtime and deployment configurations for Render and Railway
- [x] In-canvas commenting and reply threads
- [x] Shared cursors and selections
- [x] Page vector search with configurable semantic embeddings

---

## License & Author

Created by **[Suryakarthik-1](https://github.com/Suryakarthik-1)**.

Released under the **[MIT License](LICENSE)**.
