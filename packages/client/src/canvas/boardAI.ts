import type { CanvasObject, GenerateResult } from "@boardflow/shared";
import { createShapeId, getArrowBindings, renderPlaintextFromRichText, toRichText, type Editor, type TLArrowBinding, type TLArrowShape, type TLFrameShape } from "tldraw";

export function projectPage(editor: Editor): CanvasObject[] {
  return editor.getCurrentPageShapes().flatMap((shape) => {
    const bounds = editor.getShapePageBounds(shape);
    if (!bounds) return [];
    const text = "richText" in shape.props
      ? renderPlaintextFromRichText(editor, shape.props.richText)
      : "text" in shape.props ? shape.props.text : editor.isShapeOfType<TLFrameShape>(shape, "frame") ? shape.props.name : undefined;
    const arrow = editor.isShapeOfType<TLArrowShape>(shape, "arrow") ? getArrowBindings(editor, shape) : undefined;
    return [{
      id: shape.id, type: shape.type, text,
      x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h,
      ...(arrow && { from: arrow.start?.toId, to: arrow.end?.toId, label: text }),
    }];
  });
}

export function insertGenerated(editor: Editor, { nodes, edges }: GenerateResult) {
  if (nodes.length === 0) return;
  const ids = nodes.map(() => createShapeId());
  const position = editor.getViewportPageBounds().center;
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  editor.markHistoryStoppingPoint("Insert AI diagram");
  editor.run(() => {
    nodes.forEach((node, i) => {
      const shape = { id: ids[i], x: position.x - 100 + node.x - minX, y: position.y - 80 + node.y - minY };
      const richText = toRichText(node.text);
      const w = Math.max(32, node.w);
      const h = Math.max(32, node.h);
      if (node.type === "note") editor.createShape({ ...shape, type: "note", props: { richText, scale: w / 200 } });
      if (node.type === "text") editor.createShape({ ...shape, type: "text", props: { richText, w, autoSize: false } });
      if (node.type === "geo") editor.createShape({ ...shape, type: "geo", props: { richText, w, h } });
    });
    for (const edge of edges) {
      const from = ids[edge.from];
      const to = ids[edge.to];
      if (!from || !to || from === to) continue;
      const start = editor.getShapePageBounds(from)?.center;
      const end = editor.getShapePageBounds(to)?.center;
      if (!start || !end) continue;
      const id = createShapeId();
      editor.createShape({ id, type: "arrow", x: start.x, y: start.y, props: {
        text: edge.label ?? "", end: { x: end.x - start.x, y: end.y - start.y },
      } });
      editor.createBindings<TLArrowBinding>([
        { type: "arrow", fromId: id, toId: from, props: { terminal: "start" } },
        { type: "arrow", fromId: id, toId: to, props: { terminal: "end" } },
      ]);
    }
    editor.select(...ids);
  });
  editor.markHistoryStoppingPoint();
}