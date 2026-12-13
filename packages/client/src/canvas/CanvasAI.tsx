import { useState } from "react";
import { useEditor } from "tldraw";
import { AI_FEATURE, type AIFeature, type AIResult } from "@boardflow/shared";
import { runBoardAI } from "../api";
import { BoardDialog } from "./BoardDialog";
import { insertGenerated, projectPage } from "./boardAI";

const labels: Record<AIFeature, string> = {
  summary: "Summarize page", explain: "Explain diagram", roadmap: "Build roadmap",
  tasks: "Extract tasks", generate: "Generate shapes",
};

export function CanvasAI({ roomId, token }: { roomId: string; token: string }) {
  const editor = useEditor();
  const [feature, setFeature] = useState<AIFeature>("summary");
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<AIResult>();
  const [resultPage, setResultPage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    const page = editor.getCurrentPageId();
    setPending(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await runBoardAI(roomId, token, {
        feature, prompt: feature === "generate" ? prompt.trim() : undefined,
        canvas: { objects: projectPage(editor) }, selection: editor.getSelectedShapeIds(),
      }));
      setResultPage(page);
    } catch (err) {
      setError(`AI request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPending(false);
    }
  }

  return <BoardDialog title="Canvas AI" label="AI">
    <p>Running AI sends this page’s shape text, positions and connections to the board’s configured AI provider.</p>
    <form onSubmit={(event) => { event.preventDefault(); void run(); }}>
      <label>AI feature
        <select value={feature} disabled={pending} onChange={(event) => {
          setFeature(AI_FEATURE.parse(event.target.value)); setResult(undefined); setError("");
        }}>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {feature === "generate" && <label>What should AI create?
        <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={2000} disabled={pending} required />
      </label>}
      <button disabled={pending || (feature === "generate" && !prompt.trim())}>{pending ? "Working…" : "Run AI"}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <section className="board-ai-output" aria-label="AI result" aria-live="polite">
      {(result.feature === "summary" || result.feature === "explain") && <p>{result.markdown}</p>}
      {result.feature === "roadmap" && <><h3>{result.title}</h3>{result.phases.length === 0 && <p>No phases found.</p>}
        <ol>{result.phases.map((phase, i) => <li key={i}><strong>{phase.title}</strong> — {phase.description}</li>)}</ol></>}
      {result.feature === "tasks" && <>{result.tasks.length === 0 && <p>No tasks found.</p>}
        <ul>{result.tasks.map((task, i) => <li key={i}><strong>{task.title}</strong>{task.priority && ` (${task.priority})`}{task.estimate && ` · ${task.estimate}`}{task.description && ` — ${task.description}`}</li>)}</ul></>}
      {result.feature === "generate" && (result.nodes.length === 0 ? <p>No shapes were generated.</p> : <>
        <ul>{result.nodes.map((node, i) => <li key={i}>{node.text || node.type}</li>)}</ul>
        <button type="button" onClick={(event) => {
          if (editor.getCurrentPageId() !== resultPage) { setError("Return to the original page before inserting."); return; }
          try {
            insertGenerated(editor, result);
            setResult(undefined);
            event.currentTarget.closest("dialog")?.close();
          } catch { setError("Could not insert the generated shapes."); }
        }}>Insert on canvas</button>
      </>)}
    </section>}
  </BoardDialog>;
}