import scenarios from "./scenarios.json";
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

// Shared with the backend, which installs the same file.
export const BUILTIN_SCENARIOS = scenarios as Scenario[];
