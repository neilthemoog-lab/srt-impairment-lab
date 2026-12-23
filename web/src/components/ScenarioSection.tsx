import { useEffect, useState } from "react";
import type { Scenario, ScenarioRun } from "../api/types";
import { Button, Disclosure, Select, cx } from "./ui";

const EXAMPLE = `{
  "id": "my-test",
  "name": "My test",
  "description": "Delay then loss on the encoder leg",
  "steps": [
    { "label": "Delay 80 ms", "target": "in.media", "impairment": { "delayMs": 80 }, "seconds": 20 },
    { "label": "Loss 3%", "target": "in.media", "impairment": { "lossPct": 3 }, "seconds": 20 }
  ]
}`;

export function ScenarioSection({
  scenarios, run, onRun, onStop, onSave,
}: {
  scenarios: Scenario[];
  run: ScenarioRun | null;
  onRun: (id: string) => void;
  onStop: () => void;
  onSave: (s: Scenario) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(EXAMPLE);
  const [err, setErr] = useState<string | null>(null);
  const [, tick] = useState(0);
  const running = !!run && !run.finished;

  useEffect(() => {
    if (!id && scenarios.length) setId(scenarios[0].id);
  }, [scenarios, id]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    if (running) setOpen(true);
  }, [running]);

  const sel = scenarios.find((s) => s.id === id);
  const total = sel ? sel.steps.reduce((a, s) => a + s.seconds, 0) : 0;

  const save = async () => {
    try {
      const s = JSON.parse(text) as Scenario;
      if (!s.id || !s.name || !Array.isArray(s.steps) || !s.steps.length) throw new Error("Needs id, name and at least one step");
      await onSave({ ...s, builtIn: false, description: s.description ?? "" });
      setId(s.id);
      setEditing(false);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Disclosure
      title="Scenarios"
      note={running ? `Running · step ${run!.step + 1} of ${run!.total}` : "Timed sequences"}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <Select value={id} onChange={setId} options={scenarios.map((s) => ({ value: s.id, label: `${s.name}${s.builtIn ? "" : " (custom)"}` }))} />
          </div>
          {running ? (
            <Button variant="danger" onClick={onStop}>Stop scenario</Button>
          ) : (
            <Button variant="primary" disabled={!sel} onClick={() => sel && onRun(sel.id)}>Run</Button>
          )}
          <Button onClick={() => setEditing(!editing)}>{editing ? "Close editor" : "New / edit"}</Button>
        </div>
        {sel && !editing && (
          <p className="text-xs text-muted">
            {sel.description} {sel.steps.length} steps, {total} s. Each step replaces the settings on its path; the path is restored afterwards.
          </p>
        )}
        {editing && (
          <div className="flex flex-col gap-2">
            <textarea
              className="h-48 w-full rounded-md border border-line-strong p-3 font-mono text-[12px] outline-none focus:border-accent"
              value={text}
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex items-center gap-3">
              <Button variant="primary" onClick={save}>Save scenario</Button>
              {sel && <Button variant="ghost" onClick={() => setText(JSON.stringify({ ...sel, builtIn: undefined, id: sel.builtIn ? `${sel.id}-copy` : sel.id }, null, 2))}>Load selected as template</Button>}
              {err && <span className="text-xs text-bad">{err}</span>}
            </div>
          </div>
        )}
        {run && (run.results.length > 0 || running) && (
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1.5 font-medium">Step</th>
                <th className="py-1.5 text-right font-medium">RTT</th>
                <th className="py-1.5 text-right font-medium">Lost</th>
                <th className="py-1.5 text-right font-medium">Retransmitted</th>
                <th className="py-1.5 text-right font-medium">Unrecovered</th>
              </tr>
            </thead>
            <tbody>
              {run.results.map((r, i) => (
                <tr key={i} className="border-b border-line/60">
                  <td className="py-1.5">{r.label}</td>
                  <td className="py-1.5 text-right">{r.rttMs.toFixed(0)} ms</td>
                  <td className="py-1.5 text-right">{r.lostPct.toFixed(1)}%</td>
                  <td className="py-1.5 text-right">{r.retrans}</td>
                  <td className={cx("py-1.5 text-right", r.unrecovered > 0 ? "font-semibold text-bad" : "text-ok")}>{r.unrecovered}</td>
                </tr>
              ))}
              {running && (
                <tr className="text-muted">
                  <td className="py-1.5" colSpan={5}>
                    Step {run.step + 1}: {Math.max(0, Math.ceil((run.stepEndsAt - Date.now()) / 1000))} s left
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </Disclosure>
  );
}
