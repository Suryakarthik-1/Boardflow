import { lazy, Suspense } from "react";
import LandingPage from "./landing/LandingPage";

// The tldraw editor is code-split so the marketing landing page loads without
// pulling in the canvas engine. It lives at `/canvas/<roomId>`.
const Editor = lazy(() => import("./Editor"));
const SampleBoard = lazy(() => import("./landing/SampleBoard"));

export default function App() {
  const isSample = window.location.pathname === "/sample";
  if (isSample || window.location.pathname.startsWith("/canvas/")) {
    return (
      <Suspense fallback={<p role="status">Loading canvas…</p>}>
        {isSample ? <SampleBoard /> : <Editor />}
      </Suspense>
    );
  }
  return <LandingPage />;
}
