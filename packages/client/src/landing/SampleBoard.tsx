import { Tldraw, toRichText, type Editor } from "tldraw";
import { getAssetUrlsByImport } from "@tldraw/assets/imports.vite";
import "tldraw/tldraw.css";
import { workshopLanes } from "./workshop";
import "./sample.css";

const assetUrls = getAssetUrlsByImport();

function seedWorkshop(editor: Editor) {
  if (editor.getCurrentPageShapeIds().size > 0) return;
  editor.run(() => {
    editor.createShape({ type: "text", x: 0, y: 0, props: { richText: toRichText("What ships on Friday?"), size: "xl" } });
    workshopLanes.forEach(({ title, color, notes }, column) => {
      const x = column * 234;
      editor.createShape({ type: "text", x, y: 80, props: { richText: toRichText(title), size: "m" } });
      notes.forEach((note, row) => editor.createShape({ type: "note", x, y: 132 + row * 218, props: { color, richText: toRichText(note) } }));
    });
  }, { history: "ignore" });
  editor.zoomToFit({ immediate: true });
}

export default function SampleBoard() {
  return <main className="bf-sample">
    <header>
      <a href="/">← Boardflow</a>
      <h1>Website launch</h1>
      <small>Local demo · changes aren’t saved</small>
    </header>
    <div className="bf-sample-canvas"><Tldraw assetUrls={assetUrls} onMount={seedWorkshop} /></div>
  </main>;
}
