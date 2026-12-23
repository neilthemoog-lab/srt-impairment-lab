import { useState } from "react";
import { PRESETS, applyPreset, isActive } from "../api/presets";
import type { Impairment, Leg, TargetKey } from "../api/types";
import { Button, Disclosure, Field, NumberInput, PanelHeader, Segmented, Select, Toggle } from "./ui";

export function ImpairmentPanel({
  impairments, target, onTarget, onChange, onOutage, outageActive, children,
}: {
  impairments: Record<TargetKey, Impairment>;
  target: TargetKey;
  onTarget: (t: TargetKey) => void;
  onChange: (t: TargetKey, i: Impairment) => void;
  onOutage: (leg: Leg, seconds: number) => void;
  outageActive: boolean;
  /** Scenario section, rendered as the last disclosure. */
  children?: React.ReactNode;
}) {
  const [advanced, setAdvanced] = useState(true);
  const [outageSecs, setOutageSecs] = useState<number | null>(3);
  const [leg, dir] = target.split(".") as [Leg, "media" | "return"];
  const imp = impairments[target];
  const set = (patch: Partial<Impairment>) => onChange(target, { ...imp, ...patch, profile: "custom" });

  const profileOptions = [
    { value: "custom", label: "Custom" },
    ...PRESETS.map((p) => ({ value: p.id, label: p.name })),
  ];

  return (
    <div className="flex flex-col gap-4 p-5">
      <PanelHeader title="Impairment configuration" note="Changes apply to this pipeline" />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={leg}
          onChange={(l) => onTarget(`${l}.${dir}`)}
          options={[
            { value: "in", label: "Encoder → lab", badge: isActive(impairments["in.media"]) || isActive(impairments["in.return"]) },
            { value: "out", label: "Lab → decoder", badge: isActive(impairments["out.media"]) || isActive(impairments["out.return"]) },
          ]}
        />
        <Segmented
          value={dir}
          onChange={(d) => onTarget(`${leg}.${d}`)}
          options={[
            { value: "media", label: "Media", badge: isActive(impairments[`${leg}.media`]) },
            { value: "return", label: "Return (ACK/NAK)", badge: isActive(impairments[`${leg}.return`]) },
          ]}
        />
        {isActive(imp) && (
          <Button variant="ghost" className="ml-auto h-7 px-2" onClick={() => onChange(target, applyPreset("clean"))}>
            Reset this path
          </Button>
        )}
      </div>

      <Field label="Network profile">
        {(id) => (
          <Select id={id} value={imp.profile === "clean" || PRESETS.some((p) => p.id === imp.profile) ? imp.profile : "custom"} options={profileOptions}
            onChange={(v) => v !== "custom" && onChange(target, applyPreset(v))} />
        )}
      </Field>

      <div className="grid grid-cols-2 gap-x-5 gap-y-3">
        <Field label="Packet loss (%)">
          {(id) => <NumberInput id={id} value={imp.lossPct} max={100} step={0.1} onChange={(v) => set({ lossPct: v ?? 0 })} />}
        </Field>
        <Field label="Loss distribution">
          {(id) => (
            <div className="flex gap-3">
              <div className="flex-1">
                <Select id={id} value={imp.lossModel}
                  options={[{ value: "random", label: "Random" }, { value: "burst", label: "Burst (Gilbert-Elliott)" }]}
                  onChange={(v) => set({ lossModel: v })} />
              </div>
              {imp.lossModel === "burst" && (
                <div className="w-28" title="Mean burst length in packets">
                  <NumberInput label="Mean burst length (packets)" value={imp.burstLen} min={1} max={1000} step={1} onChange={(v) => set({ burstLen: v ?? 1 })} />
                </div>
              )}
            </div>
          )}
        </Field>
        <Field label="Delay (ms)">
          {(id) => <NumberInput id={id} value={imp.delayMs} max={10000} step={1} onChange={(v) => set({ delayMs: v ?? 0 })} />}
        </Field>
        <Field label="Jitter (ms)">
          {(id) => <NumberInput id={id} value={imp.jitterMs} max={5000} step={1} onChange={(v) => set({ jitterMs: v ?? 0 })} />}
        </Field>
      </div>

      <Disclosure title="Advanced settings" note="Optional" open={advanced} onToggle={() => setAdvanced(!advanced)}>
        <div className="grid grid-cols-4 gap-x-5 gap-y-3">
          <Field label="Duplication (%)">
            {(id) => <NumberInput id={id} value={imp.duplicatePct} max={100} step={0.1} onChange={(v) => set({ duplicatePct: v ?? 0 })} />}
          </Field>
          <Field label="Reordering (%)">
            {(id) => <NumberInput id={id} value={imp.reorderPct} max={100} step={0.1} onChange={(v) => set({ reorderPct: v ?? 0 })} />}
          </Field>
          <Field label="Corruption (%)">
            {(id) => <NumberInput id={id} value={imp.corruptPct} max={100} step={0.1} onChange={(v) => set({ corruptPct: v ?? 0 })} />}
          </Field>
          <Field label="Bandwidth limit (Mbps)">
            {(id) => <NumberInput id={id} value={imp.rateMbps} min={0.1} step={0.1} placeholder="Unlimited" onChange={(v) => set({ rateMbps: v })} />}
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <Toggle label="Jitter may reorder packets" checked={imp.jitterReorder} onChange={(v) => set({ jitterReorder: v })} />
          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <span>Outage on this leg for</span>
            <div className="w-20"><NumberInput label="Outage length (s)" value={outageSecs} min={1} max={120} step={1} onChange={setOutageSecs} /></div>
            <span>s</span>
            <Button variant="danger" disabled={outageActive || !outageSecs} onClick={() => outageSecs && onOutage(leg, outageSecs)}>
              {outageActive ? "Outage running" : "Trigger outage"}
            </Button>
          </div>
        </div>
      </Disclosure>

      {children}
    </div>
  );
}
