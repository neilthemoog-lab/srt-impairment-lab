import type { ReactNode } from "react";
import { describe, isActive } from "../api/presets";
import type { LabState, SrtEndpoint, StatsSample, TargetKey } from "../api/types";
import { TARGETS } from "../api/types";
import { Status, cx } from "./ui";

export type Block = "input" | "impairment" | "output";

function ChainBlock({
  title, subtitle, value, unit, status, selected, onSelect,
}: {
  title: string;
  subtitle: string;
  value: string;
  unit: string;
  status: ReactNode;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cx(
        "flex min-w-0 flex-1 flex-col rounded-lg border bg-white px-[17px] pt-3.5 pb-3 text-left transition-colors",
        selected ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line hover:border-line-strong",
      )}
    >
      <div className="text-[17px] font-semibold text-ink">{title}</div>
      <div className="truncate pt-0.5 text-xs text-muted">{subtitle}</div>
      <div className={cx("my-3 border-t", selected ? "border-blue-200" : "border-line")} />
      <div className="flex items-baseline gap-1.5">
        <span className="text-[22px] font-bold tracking-tight text-ink tabular-nums">{value}</span>
        <span className="text-xs font-semibold text-ink-soft">{unit}</span>
      </div>
      <div className="mt-4 flex items-center justify-between">
        {status}
        {selected && <span className="text-[11px] text-accent">Selected</span>}
      </div>
    </button>
  );
}

const endpointLabel = (e: SrtEndpoint) =>
  e.mode === "listener" ? `Listener · UDP :${e.port}` : `Caller · ${e.host || "?"}:${e.port}`;

const LEG_NAME: Record<TargetKey, string> = {
  "in.media": "Encoder leg",
  "in.return": "Encoder leg return",
  "out.media": "Decoder leg",
  "out.return": "Decoder leg return",
};

export function SignalChain({
  state, last, selected, onSelect, focusTarget,
}: {
  state: LabState;
  last: StatsSample | undefined;
  selected: Block;
  onSelect: (b: Block) => void;
  focusTarget: TargetKey;
}) {
  const { config, running, bypass } = state;
  const active = TARGETS.filter((k) => isActive(config.impairments[k]));
  const outage = Object.values(state.outageUntil).some((t) => (t ?? 0) > Date.now());
  const shown = active.includes(focusTarget) ? focusTarget : active[0] ?? focusTarget;
  const imp = config.impairments[shown];
  const legStatus = (leg: "in" | "out") => {
    const s = last?.legs[leg];
    if (!running) return <Status tone="grey">Stopped</Status>;
    if (!s?.connected) return <Status tone="orange">Waiting for peer</Status>;
    if (s.unrecovered > 0) return <Status tone="red">Connected · losing packets</Status>;
    return <Status tone="green">Connected</Status>;
  };

  let impStatus: ReactNode;
  if (outage) impStatus = <Status tone="red">Outage</Status>;
  else if (bypass) impStatus = <Status tone="grey">Bypassed</Status>;
  else if (state.scenario && !state.scenario.finished) impStatus = <Status tone="blue">Scenario {state.scenario.step + 1}/{state.scenario.total}</Status>;
  else if (active.length) impStatus = <Status tone="orange">Active · {active.length > 1 ? `${active.length} paths` : LEG_NAME[shown].toLowerCase()}</Status>;
  else impStatus = <Status tone="grey">Inactive</Status>;

  const big = imp.jitterMs > 0 ? [`${imp.jitterMs}`, "ms jitter"] : imp.delayMs > 0 ? [`${imp.delayMs}`, "ms delay"] : imp.lossPct > 0 ? [`${imp.lossPct}`, "% loss"] : ["0", "impairments"];

  return (
    <div className="flex items-center">
      <ChainBlock
        title="SRT Input"
        subtitle={endpointLabel(config.input)}
        value={(last?.legs.in.rateMbps ?? 0).toFixed(2)}
        unit="Mbps"
        status={legStatus("in")}
        selected={selected === "input"}
        onSelect={() => onSelect("input")}
      />
      <div className="h-px w-10 shrink-0 bg-slate-400" />
      <ChainBlock
        title="Impairment"
        subtitle={active.length ? describe(imp) : "No impairment applied"}
        value={big[0]}
        unit={big[1]}
        status={impStatus}
        selected={selected === "impairment"}
        onSelect={() => onSelect("impairment")}
      />
      <div className="flex w-10 shrink-0 items-center">
        <div className="h-px flex-1 bg-slate-400" />
        <svg width="8" height="10" viewBox="0 0 8 10" className="text-slate-400"><path d="M0 0l8 5-8 5z" fill="currentColor" /></svg>
      </div>
      <ChainBlock
        title="SRT Output"
        subtitle={endpointLabel(config.output)}
        value={(last?.legs.out.rateMbps ?? 0).toFixed(2)}
        unit="Mbps"
        status={legStatus("out")}
        selected={selected === "output"}
        onSelect={() => onSelect("output")}
      />
    </div>
  );
}
