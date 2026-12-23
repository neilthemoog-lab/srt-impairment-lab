import type { Impairment, LabConfig, Scenario } from "./types";

export const CLEAN: Impairment = {
  profile: "clean",
  lossPct: 0,
  lossModel: "random",
  burstLen: 4,
  delayMs: 0,
  jitterMs: 0,
  jitterReorder: false,
  duplicatePct: 0,
  reorderPct: 0,
  corruptPct: 0,
  rateMbps: null,
};

export interface Preset {
  id: string;
  name: string;
  values: Partial<Impairment>;
}

export const PRESETS: Preset[] = [
  { id: "clean", name: "Clean (no impairment)", values: {} },
  { id: "good", name: "Good internet", values: { delayMs: 20, jitterMs: 3, lossPct: 0.1 } },
  { id: "broadband", name: "Busy broadband", values: { delayMs: 40, jitterMs: 10, lossPct: 1 } },
  { id: "mobile", name: "4G / 5G mobile", values: { delayMs: 60, jitterMs: 25, lossPct: 2, lossModel: "burst", burstLen: 6 } },
  { id: "longhaul", name: "Long-haul transit", values: { delayMs: 150, jitterMs: 5, lossPct: 0.5 } },
  { id: "satellite", name: "GEO satellite", values: { delayMs: 300, jitterMs: 10, lossPct: 0.5 } },
  { id: "congested", name: "Congested uplink", values: { delayMs: 30, jitterMs: 15, lossPct: 5, lossModel: "burst", burstLen: 10 } },
];

export function applyPreset(id: string): Impairment {
  const p = PRESETS.find((x) => x.id === id);
  return { ...CLEAN, ...(p?.values ?? {}), profile: p ? id : "custom" };
}

export function isActive(i: Impairment): boolean {
  return (
    i.lossPct > 0 ||
    i.delayMs > 0 ||
    i.jitterMs > 0 ||
    i.duplicatePct > 0 ||
    i.reorderPct > 0 ||
    i.corruptPct > 0 ||
    i.rateMbps !== null
  );
}

export function describe(i: Impairment): string {
  const parts: string[] = [];
  if (i.lossPct > 0) parts.push(`Loss ${i.lossPct}%${i.lossModel === "burst" ? ` (bursts ~${i.burstLen})` : ""}`);
  if (i.delayMs > 0) parts.push(`Delay ${i.delayMs} ms`);
  if (i.jitterMs > 0) parts.push(`Jitter ${i.jitterMs} ms${i.jitterReorder ? " (reorders)" : ""}`);
  if (i.duplicatePct > 0) parts.push(`Duplicate ${i.duplicatePct}%`);
  if (i.reorderPct > 0) parts.push(`Reorder ${i.reorderPct}%`);
  if (i.corruptPct > 0) parts.push(`Corrupt ${i.corruptPct}%`);
  if (i.rateMbps !== null) parts.push(`Limit ${i.rateMbps} Mbps`);
  return parts.length ? parts.join(" · ") : "None";
}

export const DEFAULT_CONFIG: LabConfig = {
  input: { mode: "caller", host: "203.0.113.10", port: 9000, latencyMs: 500, passphrase: "", pbkeylen: 16 },
  output: { mode: "listener", host: "", port: 9001, latencyMs: 500, passphrase: "", pbkeylen: 16 },
  impairments: {
    "in.media": { ...CLEAN },
    "in.return": { ...CLEAN },
    "out.media": { ...CLEAN },
    "out.return": { ...CLEAN },
  },
};

const step = (label: string, impairment: Partial<Impairment>, seconds = 25) =>
  ({ label, target: "in.media", impairment, seconds }) as const;

export const BUILTIN_SCENARIOS: Scenario[] = [
  {
    id: "loss-ladder",
    name: "Loss ladder",
    description: "Random loss on the encoder leg, rising from 0.5% to 10%.",
    builtIn: true,
    steps: [0, 0.5, 1, 2, 5, 10].map((l) => step(l ? `Loss ${l}%` : "Baseline", { lossPct: l })),
  },
  {
    id: "latency-rule",
    name: "Latency vs RTT",
    description: "2% loss with rising delay, to find where SRT latency stops recovering.",
    builtIn: true,
    steps: [0, 50, 100, 150, 200].map((d) => step(`Delay ${d} ms + loss 2%`, { delayMs: d, lossPct: 2 })),
  },
  {
    id: "burst",
    name: "Burst loss",
    description: "About 4% average loss in bursts of 2, 4, 8 and 16 packets.",
    builtIn: true,
    steps: [2, 4, 8, 16].map((b) => step(`Bursts of ${b}`, { lossPct: 4, lossModel: "burst", burstLen: b })),
  },
  {
    id: "outage",
    name: "Outage recovery",
    description: "Total loss for 2 s, then 8 s (beyond the 5 s SRT timeout).",
    builtIn: true,
    steps: [
      step("Baseline", {}, 15),
      step("Outage 2 s", { lossPct: 100 }, 2),
      step("Recovery", {}, 20),
      step("Outage 8 s", { lossPct: 100 }, 8),
      step("Recovery", {}, 25),
    ],
  },
];
