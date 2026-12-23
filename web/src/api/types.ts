// Shared contract between the UI and the backend (REST + WebSocket).

export type Leg = "in" | "out";
export type Direction = "media" | "return";
export type TargetKey = `${Leg}.${Direction}`;

export const TARGETS: TargetKey[] = ["in.media", "in.return", "out.media", "out.return"];

export interface Impairment {
  profile: string;
  lossPct: number;
  lossModel: "random" | "burst";
  /** Mean burst length in packets, used when lossModel is "burst". */
  burstLen: number;
  delayMs: number;
  jitterMs: number;
  /** netem jitter reorders packets unless this is false. */
  jitterReorder: boolean;
  duplicatePct: number;
  reorderPct: number;
  corruptPct: number;
  /** null means unlimited. */
  rateMbps: number | null;
}

export interface SrtEndpoint {
  mode: "listener" | "caller";
  /** Remote address when mode is "caller". */
  host: string;
  port: number;
  latencyMs: number;
  /** Empty means no encryption. */
  passphrase: string;
  pbkeylen: 16 | 24 | 32;
}

export interface LabConfig {
  input: SrtEndpoint;
  output: SrtEndpoint;
  impairments: Record<TargetKey, Impairment>;
}

export interface ScenarioStep {
  label: string;
  target: TargetKey;
  impairment: Partial<Impairment>;
  seconds: number;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  steps: ScenarioStep[];
}

export interface ScenarioStepResult {
  label: string;
  rttMs: number;
  lostPct: number;
  retrans: number;
  unrecovered: number;
}

export interface ScenarioRun {
  scenarioId: string;
  name: string;
  step: number;
  total: number;
  stepEndsAt: number;
  results: ScenarioStepResult[];
  finished: boolean;
}

export interface LabState {
  running: boolean;
  bypass: boolean;
  config: LabConfig;
  /** Epoch ms when an active outage ends, per leg. */
  outageUntil: Partial<Record<Leg, number>>;
  scenario: ScenarioRun | null;
}

export interface LegStats {
  connected: boolean;
  peer: string | null;
  rateMbps: number;
  rttMs: number;
  packets: number;
  lost: number;
  retrans: number;
  unrecovered: number;
  negotiatedLatencyMs: number | null;
}

export interface QueueStats {
  sentPackets: number;
  dropped: number;
  backlog: number;
}

export interface StatsSample {
  /** Epoch ms. Counters cover the interval since the previous sample. */
  t: number;
  intervalMs: number;
  legs: Record<Leg, LegStats>;
  queues: Record<TargetKey, QueueStats>;
}

export interface LogEntry {
  t: number;
  level: "info" | "warn" | "error";
  source: string;
  message: string;
}

export type ServerMessage =
  | { type: "state"; data: LabState }
  | { type: "stats"; data: StatsSample }
  | { type: "log"; data: LogEntry };

export interface ExportBundle {
  exportedAt: string;
  state: LabState;
  stats: StatsSample[];
  logs: LogEntry[];
}

export interface LabApi {
  getState(): Promise<LabState>;
  applyConfig(config: LabConfig): Promise<LabState>;
  setRunning(running: boolean): Promise<LabState>;
  setBypass(enabled: boolean): Promise<LabState>;
  triggerOutage(leg: Leg, seconds: number): Promise<LabState>;
  getScenarios(): Promise<Scenario[]>;
  saveScenario(s: Scenario): Promise<Scenario[]>;
  runScenario(id: string): Promise<LabState>;
  stopScenario(): Promise<LabState>;
  getLogs(): Promise<LogEntry[]>;
  exportBundle(): Promise<ExportBundle>;
  /** Opens the live feed; returns a function that closes it. */
  subscribe(onMessage: (m: ServerMessage) => void, onStatus: (connected: boolean) => void): () => void;
}
