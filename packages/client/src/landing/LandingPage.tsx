import { useOpenBoard } from "./useOpenBoard";
import "./landing.css";

const sourceUrl = "https://github.com/Suryakarthik-1/Boardflow";
const lanes = [
  { title: "Questions", notes: ["What should the homepage say first?", "Who can review the mobile draft?"] },
  { title: "Decisions", notes: ["Lead with a product walkthrough", "Keep the signup form to one field"] },
  { title: "Next steps", notes: ["Draft the new headline", "Test signup on a phone"] },
];

export default function LandingPage() {
  const { open, pending, error } = useOpenBoard();

  return (
    <div className="bf-home">
      <header className="bf-nav bf-wrap">
        <a href="/" className="bf-brand"><span className="bf-mark" aria-hidden="true"><i /><i /><i /></span>Boardflow</a>
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href={sourceUrl}>GitHub <span aria-hidden="true">↗</span></a>
        </nav>
      </header>

      <main>
        <section className="bf-hero bf-wrap" aria-labelledby="home-title">
          <div className="bf-intro">
            <p className="bf-kicker">The shared whiteboard</p>
            <h1 id="home-title">A whiteboard <em>for work in progress.</em></h1>
            <p className="bf-lede">Sketch a flow, sort out a launch plan, or run a workshop. Share the link and let everyone work on the same board.</p>
            <button type="button" className="bf-start" onClick={open} disabled={pending}>
              {pending ? "Creating board…" : "Start a board"}<span aria-hidden="true">↗</span>
            </button>
            {error ? <p className="bf-feedback" role="alert">{error}</p> : <p className="bf-feedback">No account needed.</p>}
          </div>

          <figure className="bf-example" aria-label="Website launch workshop example">
            <figcaption className="bf-example-bar">
              <span>Website launch</span><span>Example board</span>
            </figcaption>
            <div className="bf-example-paper">
              <p className="bf-kicker">Launch workshop</p>
              <p className="bf-example-title">What ships on Friday?</p>
              <div className="bf-lanes">
                {lanes.map(({ title, notes }, i) => (
                  <section className="bf-lane" key={title}>
                    <h2><span aria-hidden="true">0{i + 1}</span> {title}</h2>
                    <ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul>
                  </section>
                ))}
              </div>
            </div>
          </figure>
        </section>

        <section className="bf-how bf-wrap" id="how" aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <dl>
            <div><dt>Share a link and start drawing</dt><dd>Everyone edits the same canvas. If your connection drops while you work, your edits sync when you’re back.</dd></div>
            <div><dt>Save a version before a big change</dt><dd>Name a checkpoint in History. Restore it for everyone if you need to go back.</dd></div>
            <div><dt>Turn the board into next steps</dt><dd>Ask Canvas AI to pull out tasks, explain a diagram, or suggest new notes. You decide what to put on the board.</dd></div>
          </dl>
        </section>
      </main>

      <footer className="bf-footer bf-wrap"><span>Boardflow</span><a href={sourceUrl}>Source on GitHub <span aria-hidden="true">↗</span></a></footer>
    </div>
  );
}
