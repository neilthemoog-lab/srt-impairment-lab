// In-browser stand-in for the backend. Same interface as HttpApi; stats react to the settings.
import { BUILTIN_SCENARIOS, CLEAN, DEFAULT_CONFIG, describe } from "./presets";
import type {
  ExportBundle, Impairment, LabApi, LabConfig, LabState, Leg, LegStats, LogEntry, QueueStats,
  Scenario, ServerMessage, StatsSample, StreamInfo, StreamPid, TargetKey,
} from "./types";
import { TARGETS } from "./types";

const TICK_MS = 1000;
const STREAM_MBPS = 10.7;
const PAYLOAD_BITS = 1316 * 8;
const BASE_RTT: Record<Leg, number> = { in: 72, out: 72 };
const PEER_IDLE_TIMEOUT_MS = 5000;

const clone = <T,>(v: T): T => structuredClone(v);
const jitter = (spread: number) => (Math.random() - 0.5) * 2 * spread;

export class MockApi implements LabApi {
  private state: LabState = {
    running: true,
    bypass: false,
    config: clone(DEFAULT_CONFIG),
    outageUntil: {},
    scenario: null,
  };
  private scenarios: Scenario[] = clone(BUILTIN_SCENARIOS);
  private logs: LogEntry[] = [];
  private history: StatsSample[] = [];
  private listeners = new Set<(m: ServerMessage) => void>();
  private timer: number | undefined;
  private scenarioTimer: number | undefined;
  private scenarioBase: Impairment | null = null;
  private stepAcc = { rtt: 0, n: 0, pkts: 0, lost: 0, retrans: 0, unrec: 0 };
  private queues = Object.fromEntries(TARGETS.map((k) => [k, { sentPackets: 0, dropped: 0, backlog: 0 }])) as Record<TargetKey, QueueStats>;
  private silentSince: Record<Leg, number | null> = { in: null, out: null };
  private connectedSince: Record<Leg, number | null> = { in: null, out: null };
  private ticks = 0;
  private stream: StreamInfo | null = null;

  constructor() {
    this.log("info", "lab", "Simulated backend started");
    this.log("info", "srtlab-in", "Calling encoder at 203.0.113.10:9000");
    this.log("info", "srtlab-in", "SRT connected, negotiated latency 500 ms");
    this.log("info", "srtlab-out", "Decoder connected from 198.51.100.7:51022");
  }

  async getState() { return clone(this.state); }

  async applyConfig(config: LabConfig) {
    const prev = this.state.config;
    this.state.config = clone(config);
    for (const k of TARGETS) {
      if (JSON.stringify(prev.impairments[k]) !== JSON.stringify(config.impairments[k])) {
        this.log("info", "impair", `${k}: ${describe(config.impairments[k])}`);
      }
    }
    for (const leg of ["input", "output"] as const) {
      if (JSON.stringify(prev[leg]) !== JSON.stringify(config[leg])) {
        this.log("warn", leg === "input" ? "srtlab-in" : "srtlab-out", "SRT settings changed, leg restarted");
      }
    }
    return this.pushState();
  }

  async setRunning(running: boolean) {
    this.state.running = running;
    this.log(running ? "info" : "warn", "lab", running ? "Pipeline started" : "Pipeline stopped");
    if (!running) this.endScenario(false);
    return this.pushState();
  }

  async setBypass(enabled: boolean) {
    this.state.bypass = enabled;
    this.log("info", "impair", enabled ? "Bypass on: impairments suspended" : "Bypass off: impairments restored");
    return this.pushState();
  }

  async triggerOutage(leg: Leg, seconds: number) {
    this.state.outageUntil[leg] = Date.now() + seconds * 1000;
    this.log("warn", "impair", `Outage on ${leg === "in" ? "encoder" : "decoder"} leg for ${seconds} s`);
    return this.pushState();
  }

  async getScenarios() { return clone(this.scenarios); }

  async saveScenario(s: Scenario) {
    this.scenarios = [...this.scenarios.filter((x) => x.id !== s.id), { ...s, builtIn: false }];
    this.log("info", "scenario", `Saved scenario "${s.name}"`);
    return clone(this.scenarios);
  }

  async runScenario(id: string) {
    const s = this.scenarios.find((x) => x.id === id);
    if (!s) throw new Error(`No scenario ${id}`);
    this.endScenario(false);
    this.scenarioBase = clone(this.state.config.impairments[s.steps[0].target]);
    this.state.scenario = { scenarioId: s.id, name: s.name, step: 0, total: s.steps.length, stepEndsAt: 0, results: [], finished: false };
    this.log("info", "scenario", `Running "${s.name}" (${s.steps.length} steps)`);
    this.startStep(s, 0);
    return this.pushState();
  }

  async stopScenario() {
    this.endScenario(true);
    return this.pushState();
  }

  async getLogs() { return clone(this.logs); }

  async exportBundle(): Promise<ExportBundle> {
    return { exportedAt: new Date().toISOString(), state: clone(this.state), stream: clone(this.stream), stats: clone(this.history), logs: clone(this.logs) };
  }

  subscribe(onMessage: (m: ServerMessage) => void, onStatus: (c: boolean) => void) {
    this.listeners.add(onMessage);
    onStatus(true);
    onMessage({ type: "state", data: clone(this.state) });
    onMessage({ type: "stream", data: clone(this.stream) });
    if (this.timer === undefined) this.timer = window.setInterval(() => this.tick(), TICK_MS);
    return () => {
      this.listeners.delete(onMessage);
      if (this.listeners.size === 0 && this.timer !== undefined) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    };
  }

  // ---------------- internals ----------------

  private emit(m: ServerMessage) { this.listeners.forEach((l) => l(m)); }

  private pushState() {
    const s = clone(this.state);
    this.emit({ type: "state", data: s });
    return s;
  }

  private log(level: LogEntry["level"], source: string, message: string) {
    const e = { t: Date.now(), level, source, message };
    this.logs.push(e);
    if (this.logs.length > 1000) this.logs.shift();
    this.emit({ type: "log", data: e });
  }

  private startStep(s: Scenario, i: number) {
    const st = s.steps[i];
    const run = this.state.scenario!;
    this.state.config.impairments[st.target] = { ...CLEAN, ...st.impairment, profile: "custom" };
    run.step = i;
    run.stepEndsAt = Date.now() + st.seconds * 1000;
    this.stepAcc = { rtt: 0, n: 0, pkts: 0, lost: 0, retrans: 0, unrec: 0 };
    this.log("info", "scenario", `Step ${i + 1}/${s.steps.length}: ${st.label}`);
    this.pushState();
    this.scenarioTimer = window.setTimeout(() => {
      const a = this.stepAcc;
      run.results.push({
        label: st.label,
        rttMs: a.n ? a.rtt / a.n : 0,
        lostPct: a.pkts ? (100 * a.lost) / a.pkts : 0,
        retrans: a.retrans,
        unrecovered: a.unrec,
      });
      if (i + 1 < s.steps.length) this.startStep(s, i + 1);
      else this.endScenario(false, true);
    }, st.seconds * 1000);
  }

  private endScenario(stopped: boolean, finished = false) {
    if (this.scenarioTimer !== undefined) clearTimeout(this.scenarioTimer);
    this.scenarioTimer = undefined;
    const run = this.state.scenario;
    if (!run || run.finished) return;
    const s = this.scenarios.find((x) => x.id === run.scenarioId);
    if (s && this.scenarioBase) this.state.config.impairments[s.steps[0].target] = this.scenarioBase;
    this.scenarioBase = null;
    run.finished = true;
    if (stopped) this.log("warn", "scenario", `Stopped "${run.name}"`);
    if (finished) this.log("info", "scenario", `Finished "${run.name}"`);
    this.pushState();
  }

  private effective(k: TargetKey, leg: Leg): Impairment {
    const now = Date.now();
    if ((this.state.outageUntil[leg] ?? 0) > now && k.endsWith("media")) return { ...CLEAN, lossPct: 100 };
    if (this.state.bypass) return CLEAN;
    return this.state.config.impairments[k];
  }

  private legStats(leg: Leg, offeredMbps: number): LegStats {
    const media = this.effective(`${leg}.media`, leg);
    const back = this.effective(`${leg}.return`, leg);
    const ep = leg === "in" ? this.state.config.input : this.state.config.output;
    const dt = TICK_MS / 1000;

    const outage = media.lossPct >= 100;
    if (!this.state.running) this.silentSince[leg] = null;
    else if (outage) this.silentSince[leg] ??= Date.now();
    else this.silentSince[leg] = null;
    const timedOut = this.silentSince[leg] !== null && Date.now() - this.silentSince[leg]! > PEER_IDLE_TIMEOUT_MS;

    if (!this.state.running || timedOut || offeredMbps === 0) {
      if (timedOut && this.silentSince[leg]! + PEER_IDLE_TIMEOUT_MS + TICK_MS > Date.now()) {
        this.log("error", leg === "in" ? "srtlab-in" : "srtlab-out", "Peer idle timeout, connection closed");
      }
      this.connectedSince[leg] = null;
      return { connected: false, peer: null, peerName: null, connectedSince: null, rateMbps: 0, rttMs: 0, packets: 0, lost: 0, retrans: 0, unrecovered: 0, negotiatedLatencyMs: null };
    }

    const rtt = Math.max(1, BASE_RTT[leg] + media.delayMs + back.delayMs + Math.abs(jitter(media.jitterMs)) + jitter(0.4));
    const pkts = Math.round((offeredMbps * 1e6 * dt) / PAYLOAD_BITS);
    const lossFrac = Math.min(1, media.lossPct / 100 + (media.jitterReorder ? media.jitterMs / 100 : 0) + media.reorderPct / 200);
    const lost = outage ? pkts : Math.round(pkts * lossFrac * (0.85 + Math.random() * 0.3));
    const retrans = outage ? 0 : Math.round(lost * (1.1 + back.lossPct / 100) + pkts * (back.lossPct / 400));

    // SRT recovers loss only while latency leaves room for a few round trips.
    const headroom = ep.latencyMs / rtt;
    let unrecovered = 0;
    if (outage) unrecovered = pkts;
    else if (lost > 0 && headroom < 4) unrecovered = Math.round(lost * Math.min(1, ((4 - headroom) / 4) ** 2) * (media.lossModel === "burst" ? 1.5 : 1));

    let rate = outage ? 0 : offeredMbps * (1 + lossFrac * 1.1);
    if (media.rateMbps !== null && rate > media.rateMbps) {
      unrecovered += Math.round(pkts * (1 - media.rateMbps / rate));
      rate = media.rateMbps;
    }
    const q = this.queues[`${leg}.media`];
    q.sentPackets += pkts - (outage ? pkts : 0);
    q.backlog = media.rateMbps !== null && offeredMbps > media.rateMbps ? Math.min(20000, q.backlog + pkts) : Math.round(pkts * (media.delayMs / 1000));
    if (q.backlog >= 20000) q.dropped += pkts;
    this.queues[`${leg}.return`].sentPackets += Math.round(pkts / 10);

    if (leg === "in" && this.state.scenario && !this.state.scenario.finished) {
      const a = this.stepAcc;
      a.rtt += rtt; a.n += 1; a.pkts += pkts; a.lost += lost; a.retrans += retrans; a.unrec += unrecovered;
    }

    return {
      connected: true,
      peer: leg === "in" ? `${this.state.config.input.host}:${this.state.config.input.port}` : "198.51.100.7:51022",
      peerName: leg === "in" ? "encoder.example.net" : null,
      connectedSince: (this.connectedSince[leg] ??= Date.now()),
      rateMbps: rate + jitter(0.05),
      rttMs: rtt,
      packets: pkts,
      lost,
      retrans,
      unrecovered: Math.min(unrecovered, pkts),
      negotiatedLatencyMs: ep.latencyMs,
    };
  }

  private tick() {
    const inStats = this.legStats("in", this.state.running ? STREAM_MBPS + jitter(0.15) : 0);
    const delivered = inStats.connected ? Math.max(0, STREAM_MBPS * (1 - inStats.unrecovered / Math.max(1, inStats.packets))) : 0;
    const outStats = this.legStats("out", delivered);
    const sample: StatsSample = { t: Date.now(), intervalMs: TICK_MS, legs: { in: inStats, out: outStats }, queues: clone(this.queues) };
    this.history.push(sample);
    if (this.history.length > 3600) this.history.shift();
    if (inStats.unrecovered > 0 && Math.random() < 0.5) {
      this.log("warn", "srtlab-in", `continuity: ${Math.ceil(inStats.unrecovered / 7)} TS packets missing`);
    }
    this.emit({ type: "stats", data: sample });
    if (++this.ticks % 5 === 0) {
      this.stream = inStats.connected ? mockStream(inStats.rateMbps, Math.ceil(inStats.unrecovered / 7)) : null;
      this.emit({ type: "stream", data: clone(this.stream) });
    }
  }
}

function mockStream(totalMbps: number, discontinuities: number): StreamInfo {
  const audio = (pid: number, lang: string): StreamPid => ({
    pid, kind: "audio", description: `HE-AAC audio, stereo (${lang})`, bitrateMbps: 0.272, language: lang,
    scrambled: false, discontinuities: 0, pcr: false, services: [1],
  });
  const pids: StreamPid[] = [
    { pid: 0, kind: "psi", description: "PAT", bitrateMbps: 0.006, language: null, scrambled: false, discontinuities: 0, pcr: false, services: [] },
    { pid: 17, kind: "psi", description: "SDT/BAT", bitrateMbps: 0.001, language: null, scrambled: false, discontinuities: 0, pcr: false, services: [] },
    { pid: 100, kind: "psi", description: "PMT", bitrateMbps: 0.006, language: null, scrambled: false, discontinuities: 0, pcr: false, services: [1] },
    { pid: 101, kind: "video", description: "AVC video (1920x1080, high profile, level 4.0, 4:2:0)", bitrateMbps: Math.max(0, totalMbps - 1.1),
      language: null, scrambled: false, discontinuities, pcr: true, services: [1] },
    audio(201, "eng"), audio(202, "eng"), audio(203, "fra"), audio(204, "deu"),
  ];
  return {
    t: Date.now(), intervalS: 5, tsId: 1, networkId: 65280, kind: "SPTS", bitrateMbps: totalMbps,
    transportErrors: 0, invalidSyncs: 0,
    services: [{ id: 1, name: "Test service", provider: "Simulated", typeName: "Advanced codec HD digital television service",
      bitrateMbps: totalMbps, pmtPid: 100, pcrPid: 101, scrambled: false, pids: [100, 101, 201, 202, 203, 204] }],
    pids,
    tables: [
      { pid: 0, tid: 0, name: "PAT", repetitionMs: 250, version: 0 },
      { pid: 17, tid: 0x42, name: "SDT", repetitionMs: 1000, version: 0 },
      { pid: 100, tid: 2, name: "PMT", repetitionMs: 250, version: 0 },
    ],
  };
}
