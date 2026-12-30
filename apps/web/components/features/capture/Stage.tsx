"use client";
import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { Layer } from "@/components/ui/layer";
import { Button } from "@/components/ui";
import type { Me } from "@/lib/types";
import { endCount, finishScroll } from "./actions";
import { setHub, useHub } from "./store";
import { useRecorder } from "./engine/recorder";
import { PickLayer } from "./PickLayer";
import { Counting, RecordArea, RecordingBar, RecordSetup } from "./RecordUi";
import { Bar } from "./parts";

const Editor = dynamic(() => import("./editor/Editor"), { ssr: false });
const Review = dynamic(() => import("./Review"), { ssr: false });

/** Everything of Capture & Record that lies over the page. It is loaded only when it is needed. */
export default function Stage({ me }: { me: Me | undefined }) {
  const h = useHub(), r = useRecorder(); const doc = h.docs.find((d) => d.id === h.open) ?? h.docs.at(-1);
  return (
    <Layer open>
      {h.pick?.aim === "picture" && <PickLayer pick={h.pick} onCancel={() => setHub((x) => ({ pick: null, editor: x.docs.length > 0 }))} />}
      <RecordArea />{h.count > 0 && <Counting n={h.count} onStop={() => { endCount(); setHub((x) => ({ editor: x.docs.length > 0 })); }} text="The picture is taken" />}
      {h.busy && <div data-capture-ui role="status" className="cap-float bottom-6 left-1/2 w-72 -translate-x-1/2 space-y-2 p-4"><p className="text-sm font-bold">{h.busy}…</p><Bar part={h.part} label={h.busy} /></div>}
      {h.scroll && <Scroll />}{h.flash > 0 && <div key={h.flash} aria-hidden data-capture-ui className="cap-flash" />}
      {h.setup && r.phase === "idle" && <RecordSetup setup={h.setup} />}{r.phase !== "idle" && <RecordingBar />}
      {h.editor && doc && <Editor doc={doc} docs={h.docs} me={me} />}
      {h.video && !h.pick && <Review key={h.video.id} video={h.video} me={me} />}
    </Layer>
  );
}

/** While the person scrolls another window: how much has arrived, and what to do when it goes too fast. */
function Scroll() {
  const { scroll } = useHub(), c = useRef<HTMLButtonElement>(null); useEffect(() => c.current?.focus(), []); const s = scroll!.state();
  const say = { scroll: "Now go to the other window and scroll down slowly.", good: "Good. Keep scrolling, then come back here.", fast: "That was too far at once. Scroll back up a little, then go on slowly.", full: "The picture has reached its largest length." }[s.hint];
  return <div role="dialog" aria-label="Scrolling window" data-capture-ui className="cap-float bottom-6 left-1/2 w-[22rem] -translate-x-1/2 space-y-3 p-4"><p className="font-extrabold">Scrolling window</p><p role="status" className="text-sm">{say}</p><p className="text-sm muted"><span data-no-translate className="font-bold tabular-nums text-(--text)">{s.height}</span> pixels high so far, <span data-no-translate className="tabular-nums">{s.pieces}</span> pieces joined</p><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => { scroll!.stop(); setHub({ scroll: null }); }}>Cancel</Button><Button ref={c} size="sm" onClick={finishScroll} disabled={!s.height}>Finish</Button></div></div>;
}
