import { atom, createPresenceStateDerivation, InstancePresenceRecordType, react, type TLInstancePresence, type TLStore } from "tldraw";
import type { WebsocketProvider } from "y-websocket";

export function bindPresence(store: TLStore, awareness: WebsocketProvider["awareness"], user: { id: string; name: string; color: string }) {
  const local = createPresenceStateDerivation(atom("board guest", user))(store);
  // Use a per-connection identity for native cursors so two tabs don't collapse into one peer.
  const idFor = (client: number) => InstancePresenceRecordType.createId(`peer-${client}`);
  let frame = 0;
  const stop = react("publish board presence", () => {
    const presence = local.get();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => awareness.setLocalStateField("canvas", presence));
  });

  const receive = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    const put: TLInstancePresence[] = [];
    const drop: TLInstancePresence["id"][] = [];
    for (const client of new Set([...added, ...updated, ...removed])) {
      if (client === awareness.clientID) continue;
      try {
        const state = awareness.getStates().get(client);
        if (!state?.canvas) { drop.push(idFor(client)); continue; }
        put.push(InstancePresenceRecordType.validator.validate({
          ...state.canvas, id: idFor(client), userId: `peer-${client}`,
        }));
      } catch { drop.push(idFor(client)); }
    }
    if (drop.length || put.length) store.mergeRemoteChanges(() => {
      store.remove(drop);
      store.put(put);
    });
  };
  awareness.on("change", receive);
  receive({ added: [...awareness.getStates().keys()], updated: [], removed: [] });
  return () => {
    stop();
    cancelAnimationFrame(frame);
    awareness.off("change", receive);
  };
}
