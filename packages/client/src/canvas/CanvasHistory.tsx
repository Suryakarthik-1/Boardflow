import { useState } from "react";
import { useEditor } from "tldraw";
import { SnapshotSchema, type Snapshot } from "@boardflow/shared";
import type { WebsocketProvider } from "y-websocket";
import { boardRequest } from "../api";
import { BoardDialog } from "./BoardDialog";
import { restoreVersion } from "./restoreVersion";

export function CanvasHistory({ roomId, token, provider }: {
  roomId: string; token: string; provider: WebsocketProvider;
}) {
  const editor = useEditor();
  const [versions, setVersions] = useState<Snapshot[]>([]);
  const [label, setLabel] = useState("");
  const [confirm, setConfirm] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  function requireConnection() {
    if (!provider.wsconnected || !provider.synced) throw new Error("Reconnect to the board first.");
  }

  return <BoardDialog title="Version history" label="History" onOpen={() => {
    if (busy) return;
    setConfirm(undefined);
    void perform(async () => {
      const res = await boardRequest(roomId, token, "snapshots");
      setVersions(SnapshotSchema.array().parse((await res.json()).snapshots)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    });
  }}>
    <p>Save a named version of the whole board, including all pages.</p>
    <form onSubmit={(event) => {
      event.preventDefault();
      void perform(async () => {
        requireConnection();
        const res = await boardRequest(roomId, token, "snapshots", { label: label.trim() || undefined });
        const version = SnapshotSchema.parse(await res.json());
        setVersions((current) => [version, ...current]);
        setLabel("");
      });
    }}>
      <label>Version name<input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={200} disabled={busy} /></label>
      <button disabled={busy || Boolean(confirm)}>Save version</button>
    </form>
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}
    {versions.length === 0 && !busy && !error && <p>No saved versions yet.</p>}
    <ul>{versions.map((version) => {
      const title = version.label ?? "Untitled version";
      return <li key={version.id} className="board-version">
        <div><strong>{title}</strong><br /><time dateTime={version.createdAt}>{new Date(version.createdAt).toLocaleString()}</time></div>
        <button type="button" disabled={busy} aria-label={`Restore ${title}`} onClick={() => { setConfirm(version); setError(""); }}>Restore</button>
      </li>;
    })}</ul>
    {confirm && <section aria-label="Confirm version restore">
      <p>Replace the shared board with <strong>{confirm.label ?? "this saved version"}</strong>? This affects all collaborators. You can undo the restore.</p>
      <button type="button" disabled={busy} onClick={(event) => {
        const dialog = event.currentTarget.closest("dialog");
        void perform(async () => {
          requireConnection();
          const res = await boardRequest(roomId, token, `snapshots/${encodeURIComponent(confirm.id)}`);
          const bytes = new Uint8Array(await res.arrayBuffer());
          requireConnection();
          restoreVersion(editor, bytes);
          setConfirm(undefined);
          dialog?.close();
        });
      }}>Confirm restore</button>{" "}
      <button type="button" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</button>
    </section>}
  </BoardDialog>;
}