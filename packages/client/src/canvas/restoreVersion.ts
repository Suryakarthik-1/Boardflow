import { applyUpdate, Doc, type Map as YMap } from "yjs";
import { createTLStore, type Editor, type TLRecord, type TLStoreSnapshot } from "tldraw";
import { DOCUMENT_KEY, SCHEMA_KEY, STORE_KEY } from "../sync/bindStoreToYjs";

export function restoreVersion(editor: Editor, bytes: Uint8Array) {
  const archived = new Doc();
  try {
    applyUpdate(archived, bytes);
    const document = archived.getMap(DOCUMENT_KEY);
    const map = document.get(STORE_KEY) as YMap<TLRecord> | undefined;
    const schema = document.get(SCHEMA_KEY);
    if (!map || typeof schema !== "string") throw new Error("This version has no canvas data.");
    const stored = Object.fromEntries(map.entries()) as TLStoreSnapshot["store"];
    if (!Object.values(stored).some((record) => record.typeName === "page")) {
      throw new Error("This version has no canvas pages.");
    }
    const staged = createTLStore();
    staged.loadStoreSnapshot({ schema: JSON.parse(schema), store: stored });
    const next = staged.serialize("document");
    const current = Object.values(editor.store.serialize("document"));
    const firstPage = Object.values(next).find((record) => record.typeName === "page");
    if (!firstPage) throw new Error("This version has no canvas pages.");

    // Write a new document edit; applying old Yjs bytes to the live doc cannot undo newer edits.
    editor.markHistoryStoppingPoint("Restore version");
    editor.run(() => {
      editor.store.put(Object.values(next));
      if (!next[editor.getCurrentPageId()]) editor.setCurrentPage(firstPage.id);
      editor.store.remove(current.filter((record) => !next[record.id]).map((record) => record.id));
    });
    editor.markHistoryStoppingPoint();
  } finally {
    archived.destroy();
  }
}