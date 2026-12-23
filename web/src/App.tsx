import { useState } from "react";
import { simulated } from "./api";
import type { LabConfig, TargetKey } from "./api/types";
import { Header } from "./components/Header";
import { ImpairmentPanel } from "./components/ImpairmentPanel";
import { LineChart } from "./components/LineChart";
import { LogsPanel } from "./components/LogsPanel";
import { ScenarioSection } from "./components/ScenarioSection";
import { SignalChain, type Block } from "./components/SignalChain";
import { SrtPanel } from "./components/SrtPanel";
import { StatsPanel } from "./components/StatsPanel";
import { StreamPanel } from "./components/StreamPanel";
import { Button, Card, Toggle, cx } from "./components/ui";
import { useLab } from "./useLab";

type Tab = "configuration" | "statistics" | "stream" | "logs";
const BLOCK_NAME: Record<Block, string> = { input: "SRT input", impairment: "Impairment", output: "SRT output" };

export default function App() {
  const lab = useLab();
  const [block, setBlock] = useState<Block>("impairment");
  const [tab, setTab] = useState<Tab>("configuration");
  const [target, setTarget] = useState<TargetKey>("in.media");

  if (!lab.state || !lab.draft) {
    return (
      <div className="min-h-screen">
        <Header running={false} online={lab.online} simulated={simulated} onToggle={() => {}} />
        <div className="mx-auto max-w-[1024px] px-10 py-10 text-sm text-muted">Connecting to the lab…</div>
      </div>
    );
  }

  const { state, draft, stats } = lab;
  const last = stats.at(-1);
  const edit = (f: (c: LabConfig) => LabConfig) => lab.setDraft(f(structuredClone(draft)));
  const outageActive = Object.values(state.outageUntil).some((t) => (t ?? 0) > Date.now());
  const scenarioRunning = !!state.scenario && !state.scenario.finished;

  const exportJson = async () => {
    const b = await lab.exportBundle();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }));
    a.download = `srt-impair-${b.exportedAt.slice(0, 19).replace(/:/g, "")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="min-h-screen pb-10">
      <Header running={state.running} online={lab.online} simulated={simulated} onToggle={() => lab.setRunning(!state.running)} />

      <main className="mx-auto max-w-[1024px] px-10">
        <div className="flex items-end justify-between pt-5 pb-3">
          <div>
            <h1 className="text-[17px] font-semibold text-ink">Pipeline 01</h1>
            <p className="text-xs text-muted">Network simulation · Single input / output</p>
          </div>
          <Toggle label="Bypass impairment" checked={state.bypass} onChange={lab.setBypass} disabled={!state.running} />
        </div>

        <SignalChain state={{ ...state, config: draft }} last={last} selected={block} focusTarget={target}
          onSelect={(b) => { setBlock(b); setTab("configuration"); }} />

        <nav className="mt-4 flex gap-8 border-b border-line">
          {(["configuration", "statistics", "stream", "logs"] as Tab[]).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={cx("-mb-px border-b-2 pt-2 pb-2.5 text-[13px] capitalize", tab === t ? "border-accent font-semibold text-accent" : "border-transparent text-muted hover:text-ink")}>
              {t}
            </button>
          ))}
        </nav>

        {lab.error && <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-bad">{lab.error}</div>}

        <Card className="mt-4">
          {tab === "configuration" && block === "impairment" && (
            <ImpairmentPanel
              impairments={draft.impairments}
              target={target}
              onTarget={setTarget}
              onChange={(t, i) => edit((c) => ({ ...c, impairments: { ...c.impairments, [t]: i } }))}
              onOutage={lab.outage}
              outageActive={outageActive}
            >
              <ScenarioSection scenarios={lab.scenarios} run={state.scenario} onRun={lab.runScenario} onStop={lab.stopScenario} onSave={lab.saveScenario} />
            </ImpairmentPanel>
          )}
          {tab === "configuration" && block === "input" && (
            <SrtPanel title="SRT input configuration" role="input" endpoint={draft.input} stats={last?.legs.in}
              onChange={(e) => edit((c) => ({ ...c, input: e }))} />
          )}
          {tab === "configuration" && block === "output" && (
            <SrtPanel title="SRT output configuration" role="output" endpoint={draft.output} stats={last?.legs.out}
              onChange={(e) => edit((c) => ({ ...c, output: e }))} />
          )}
          {tab === "statistics" && <StatsPanel stats={stats} />}
          {tab === "stream" && <StreamPanel stream={lab.stream} legs={last?.legs} />}
          {tab === "logs" && <LogsPanel logs={lab.logs} onClear={lab.clearLogs} />}
        </Card>

        {tab === "configuration" && (
          <Card className="mt-4 px-5 pt-4 pb-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-ink">Live throughput</span>
              <span className="text-xs text-muted">Last 60 seconds{simulated && " · Simulated data"}</span>
            </div>
            <LineChart unit="M" min={10} series={[
              { name: "Input", color: "#2563eb", values: stats.map((s) => s.legs.in.rateMbps) },
              { name: "Output", color: "#16a34a", values: stats.map((s) => s.legs.out.rateMbps) },
            ]} />
          </Card>
        )}

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-muted">
            Pipeline 01 · {tab === "configuration" ? BLOCK_NAME[block] : tab[0].toUpperCase() + tab.slice(1)}
            {lab.dirty && <span className="ml-2 font-medium text-warn">· Unsaved changes</span>}
            {scenarioRunning && <span className="ml-2 font-medium text-accent">· Scenario running</span>}
          </span>
          <div className="flex gap-3">
            {lab.dirty && <Button variant="ghost" onClick={lab.revert}>Discard</Button>}
            <Button onClick={exportJson}>Export JSON</Button>
            <Button variant="primary" disabled={!lab.dirty || scenarioRunning} onClick={() => lab.apply(draft)}>
              Apply configuration
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
