import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor, useValue, type TLShapeId } from "tldraw";
import { CommentMessageSchema, CommentThreadSchema, type CommentMessage, type CommentThread } from "@boardflow/shared";
import type { Doc, Map as YMap } from "yjs";
import { BoardDialog } from "./BoardDialog";

function validValues<T extends { id: string }>(map: YMap<T>, schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } }): T[] {
  return Array.from(map.entries()).flatMap(([key, value]) => {
    const parsed = schema.safeParse(value);
    return parsed.success && parsed.data.id === key ? [parsed.data] : [];
  });
}

export function CanvasComments({ doc, name }: { doc: Doc; name: string }) {
  const editor = useEditor();
  const threads = doc.getMap<CommentThread>("commentThreads");
  const messages = doc.getMap<CommentMessage>("commentMessages");
  const [data, setData] = useState<{ threads: CommentThread[]; messages: CommentMessage[] }>({ threads: [], messages: [] });
  const [activeId, setActiveId] = useState<string>();
  const [draft, setDraft] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pageId = useValue("comments page", () => editor.getCurrentPageId(), [editor]);
  const pageThreads = data.threads.filter((thread) => thread.pageId === pageId);
  const active = pageThreads.find((thread) => thread.id === activeId);
  const posts = active ? data.messages.filter((message) => message.threadId === active.id) : [];
  const pins = useValue("comment pins", () => pageThreads.filter((thread) => !thread.resolved).flatMap((thread) => {
    const message = data.messages.find((post) => post.threadId === thread.id);
    if (!message) return [];
    const bounds = thread.shapeId ? editor.getShapePageBounds(thread.shapeId as TLShapeId) : undefined;
    const point = editor.pageToViewport(bounds ? { x: bounds.maxX, y: bounds.minY } : thread);
    return [{ ...point, id: thread.id, title: message.body.slice(0, 80) }];
  }), [editor, pageThreads, data.messages]);

  useEffect(() => {
    const refresh = () => setData({
      threads: validValues(threads, CommentThreadSchema),
      messages: validValues(messages, CommentMessageSchema).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    });
    threads.observe(refresh);
    messages.observe(refresh);
    refresh();
    return () => { threads.unobserve(refresh); messages.unobserve(refresh); };
  }, [doc, threads, messages]);

  function post() {
    const body = draft.trim();
    if (!body || active?.resolved) return;
    const id = active?.id ?? crypto.randomUUID();
    doc.transact(() => {
      if (!active) {
        const shapeId = editor.getOnlySelectedShapeId() ?? undefined;
        const bounds = shapeId && editor.getShapePageBounds(shapeId);
        const { x, y } = bounds ? { x: bounds.maxX, y: bounds.minY } : editor.getViewportPageBounds().center;
        threads.set(id, { id, pageId, shapeId, x, y, resolved: false });
      }
      const messageId = crypto.randomUUID();
      messages.set(messageId, { id: messageId, threadId: id, author: name.trim().slice(0, 80) || "Guest", body, createdAt: new Date().toISOString() });
    });
    setActiveId(id);
    setDraft("");
  }

  return <>
    <BoardDialog title="Board comments" label="Comments" dialogRef={dialog} onOpen={() => { setActiveId(undefined); setDraft(""); }}>
      {active ? <>
        <button type="button" onClick={() => { setActiveId(undefined); setDraft(""); }}>All threads</button>
        <ol className="board-comments-list">{posts.map((post) => <li key={post.id}><strong>{post.author}</strong><p>{post.body}</p></li>)}</ol>
        <button type="button" onClick={() => threads.set(active.id, { ...active, resolved: !active.resolved })}>
          {active.resolved ? "Reopen thread" : "Resolve thread"}
        </button>
      </> : <>
        <p>Select a shape to pin a comment to it, or post a comment at the center of your view.</p>
        <ul className="board-comments-list">{pageThreads.map((thread) => {
          const first = data.messages.find((message) => message.threadId === thread.id);
          return first && <li key={thread.id}><button type="button" onClick={() => { setActiveId(thread.id); setDraft(""); }}>
            {first.body.slice(0, 80)}{thread.resolved ? " (resolved)" : ""}
          </button></li>;
        })}</ul>
      </>}
      {!active?.resolved && <form onSubmit={(event) => { event.preventDefault(); post(); }}>
        <label>{active ? "Reply" : "New comment"}<textarea value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} required /></label>
        <button disabled={!draft.trim()}>{active ? "Post reply" : "Post comment"}</button>
      </form>}
    </BoardDialog>
    {createPortal(<div className="board-comment-pins">{pins.map((pin) => <button key={pin.id} type="button" style={{ left: pin.x, top: pin.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => { setActiveId(pin.id); setDraft(""); dialog.current?.showModal(); }}
      aria-label={`Open comment: ${pin.title}`} title={pin.title}>↳</button>)}</div>, editor.getContainer())}
  </>;
}
