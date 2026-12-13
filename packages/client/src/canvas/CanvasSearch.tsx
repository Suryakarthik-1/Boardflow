import { useState } from "react";
import { useEditor, type TLPageId, type TLShapeId } from "tldraw";
import { BoardSearchResultSchema, type BoardSearchResult } from "@boardflow/shared";
import { boardRequest } from "../api";
import { BoardDialog } from "./BoardDialog";
import { projectPage } from "./boardAI";

export function CanvasSearch({ roomId, token }: { roomId: string; token: string }) {
  const editor = useEditor();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ page: TLPageId; data: BoardSearchResult }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function search() {
    const page = editor.getCurrentPageId();
    setError("");
    setResult(undefined);
    setPending(true);
    try {
      const objects = projectPage(editor).flatMap(({ id, text }) => {
        const value = text?.trim().slice(0, 800);
        return value ? [{ id, text: value }] : [];
      });
      if (objects.length > 120) throw new Error("This page has more than 120 text shapes. Split it into smaller pages to search it.");
      const response = await boardRequest(roomId, token, "search", { query: query.trim(), objects });
      setResult({ page, data: BoardSearchResultSchema.parse(await response.json()) });
    } catch (err) { setError(err instanceof Error ? err.message : "Search failed."); }
    finally { setPending(false); }
  }
  return <BoardDialog title="Search board" label="Search">
    <p>Search text on the current page. If semantic search is configured, it sends your query and page text to the embedding provider.</p>
    <form onSubmit={(event) => { event.preventDefault(); void search(); }}>
      <label>Search query<input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={300} required /></label>
      <button disabled={pending || !query.trim()}>{pending ? "Searching…" : "Find matches"}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <section aria-live="polite">
      <p>{result.data.mode === "semantic" ? "Semantic search" : "Local keyword search"} · {result.data.matches.length} matches</p>
      <ul className="board-comments-list" aria-label="Matching shapes">{result.data.matches.map(({ id, text }) => <li key={id}>
        <button type="button" onClick={(event) => {
          if (editor.getCurrentPageId() !== result.page) { setError("Search the current page to find its shapes."); return; }
          const shape = editor.getShape(id as TLShapeId);
          if (!shape) { setError("That shape is no longer on the board."); return; }
          editor.select(shape.id).zoomToSelection();
          event.currentTarget.closest("dialog")?.close();
        }}>{text}</button>
      </li>)}</ul>
    </section>}
  </BoardDialog>;
}
