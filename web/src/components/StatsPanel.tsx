import type { Leg, LegStats, StatsSample, TargetKey } from "../api/types";
import { TARGETS } from "../api/types";
import { LineChart } from "./LineChart";
import { PanelHeader, cx } from "./ui";

const sum = (xs: StatsSample[], leg: Leg, k: keyof Pick<LegStats, "packets" | "lost" | "retrans" | "unrecovered">) =>
  xs.reduce((a, s) => a + s.legs[leg][k], 0);

const QUEUE_LABEL: Record<TargetKey, string> = {
  "in.media": "Encoder → lab, media",
  "in.return": "Encoder → lab, return",
  "out.media": "Lab → decoder, media",
  "out.return": "Lab → decoder, return",
};

export function StatsPanel({ stats }: { stats: StatsSample[] }) {
  const last = stats.at(-1);
  const window = stats.slice(-60);
  const secs = window.reduce((a, s) => a + s.intervalMs, 0) / 1000;

  const rows: { label: string; get: (leg: Leg) => string; warn?: (leg: Leg) => boolean }[] = [
    { label: "State", get: (l) => (last?.legs[l].connected ? "Connected" : "Not connected") },
    { label: "Peer", get: (l) => last?.legs[l].peer ?? "–" },
    { label: "Rate", get: (l) => `${(last?.legs[l].rateMbps ?? 0).toFixed(2)} Mbps` },
    { label: "Round trip", get: (l) => `${(last?.legs[l].rttMs ?? 0).toFixed(1)} ms` },
    { label: "Negotiated latency", get: (l) => (last?.legs[l].negotiatedLatencyMs != null ? `${last.legs[l].negotiatedLatencyMs} ms` : "–") },
    {
      label: "Latency / RTT",
      get: (l) => {
        const s = last?.legs[l];
        return s?.connected && s.negotiatedLatencyMs && s.rttMs ? `${(s.negotiatedLatencyMs / s.rttMs).toFixed(1)} ×` : "–";
      },
      warn: (l) => {
        const s = last?.legs[l];
        return !!s?.connected && !!s.negotiatedLatencyMs && s.negotiatedLatencyMs / s.rttMs < 3;
      },
    },
    { label: `Packets (last ${secs.toFixed(0)} s)`, get: (l) => sum(window, l, "packets").toLocaleString() },
    {
      label: "Lost",
      get: (l) => {
        const p = sum(window, l, "packets");
        const x = sum(window, l, "lost");
        return `${x.toLocaleString()} (${p ? ((100 * x) / p).toFixed(2) : "0.00"}%)`;
      },
    },
    { label: "Retransmitted", get: (l) => sum(window, l, "retrans").toLocaleString() },
    { label: "Unrecovered", get: (l) => sum(window, l, "unrecovered").toLocaleString(), warn: (l) => sum(window, l, "unrecovered") > 0 },
  ];

  return (
    <div className="flex flex-col gap-5 p-5">
      <PanelHeader title="SRT statistics" note="Lost = detected missing · Unrecovered = never arrived in time" />
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="w-1/3 py-2 font-medium" />
            <th className="py-2 font-medium">Encoder → lab (input)</th>
            <th className="py-2 font-medium">Lab → decoder (output)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-line/60">
              <td className="py-1.5 text-ink-soft">{r.label}</td>
              {(["in", "out"] as Leg[]).map((l) => (
                <td key={l} className={cx("py-1.5", r.warn?.(l) ? "font-semibold text-bad" : "text-ink")}>{r.get(l)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid grid-cols-2 gap-6">
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink">Round trip (ms)</div>
          <LineChart unit="" series={[
            { name: "Input", color: "#2563eb", values: stats.map((s) => s.legs.in.rttMs) },
            { name: "Output", color: "#16a34a", values: stats.map((s) => s.legs.out.rttMs) },
          ]} />
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink">Lost and unrecovered (packets/s)</div>
          <LineChart unit="" series={[
            { name: "Lost (input)", color: "#d97706", values: stats.map((s) => s.legs.in.lost / (s.intervalMs / 1000)) },
            { name: "Unrecovered (input)", color: "#dc2626", values: stats.map((s) => s.legs.in.unrecovered / (s.intervalMs / 1000)) },
            { name: "Lost (output)", color: "#94a3b8", values: stats.map((s) => s.legs.out.lost / (s.intervalMs / 1000)) },
          ]} />
        </div>
      </div>

      <div>
        <div className="mb-2 text-[13px] font-semibold text-ink">Impairment queues</div>
        <table className="w-full text-[13px] tabular-nums">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-2 font-medium">Path</th>
              <th className="py-2 text-right font-medium">Packets passed</th>
              <th className="py-2 text-right font-medium" title="Packets dropped by the impairment, including deliberate loss and queue overflow">Dropped by impairment</th>
              <th className="py-2 text-right font-medium">Queued now</th>
            </tr>
          </thead>
          <tbody>
            {TARGETS.map((k) => {
              const q = last?.queues[k];
              return (
                <tr key={k} className="border-b border-line/60">
                  <td className="py-1.5 text-ink-soft">{QUEUE_LABEL[k]}</td>
                  <td className="py-1.5 text-right">{(q?.sentPackets ?? 0).toLocaleString()}</td>
                  <td className="py-1.5 text-right">{(q?.dropped ?? 0).toLocaleString()}</td>
                  <td className="py-1.5 text-right">{(q?.backlog ?? 0).toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
