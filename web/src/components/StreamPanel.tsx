import type { ReactNode } from "react";
import type { Leg, LegStats, StreamInfo, StreamPid } from "../api/types";
import { PanelHeader, cx } from "./ui";

const hex = (pid: number) => `0x${pid.toString(16).toUpperCase().padStart(4, "0")}`;
const rate = (m: number) => (m >= 1 ? `${m.toFixed(2)} Mbps` : `${(m * 1000).toFixed(1)} kbps`);
const KIND: Record<StreamPid["kind"], string> = { video: "Video", audio: "Audio", psi: "PSI/SI", data: "Data", ecm: "ECM", emm: "EMM" };

function since(t: number | null) {
  if (t == null) return "–";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  const d = s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
  return `${new Date(t).toLocaleTimeString()} (${d})`;
}

function Tile({ label, children, bad }: { label: string; children: ReactNode; bad?: boolean }) {
  return (
    <div className="rounded-md border border-line px-3 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className={cx("text-[14px] font-semibold tabular-nums", bad ? "text-bad" : "text-ink")}>{children}</div>
    </div>
  );
}

function Table({ head, rows, right = [] }: { head: string[]; rows: ReactNode[][]; right?: number[] }) {
  return (
    <table className="w-full text-[13px] tabular-nums">
      <thead>
        <tr className="border-b border-line text-left text-xs text-muted">
          {head.map((h, i) => <th key={h} className={cx("py-2 pr-3 font-medium", right.includes(i) && "text-right")}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={n} className="border-b border-line/60">
            {r.map((c, i) => <td key={i} className={cx("py-1.5 pr-3 text-ink", right.includes(i) && "text-right")}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-[13px] font-semibold text-ink">{title}</div>
      {children}
    </div>
  );
}

export function StreamPanel({ stream, legs }: { stream: StreamInfo | null; legs: Record<Leg, LegStats> | undefined }) {
  const cc = stream?.pids.reduce((a, p) => a + p.discontinuities, 0) ?? 0;
  const scrambled = stream?.services.some((s) => s.scrambled) ?? false;

  return (
    <div className="flex flex-col gap-5 p-5">
      <PanelHeader
        title="Stream information"
        note={stream ? `Encoder stream · ${stream.intervalS} s analysis at ${new Date(stream.t).toLocaleTimeString()}` : "Waiting for the encoder stream"}
      />

      <Section title="Connections">
        <Table
          head={["", "Address", "Reverse DNS", "Connected since"]}
          rows={(["in", "out"] as Leg[]).map((l) => {
            const s = legs?.[l];
            return [
              <span className="text-ink-soft">{l === "in" ? "Encoder → lab" : "Lab → decoder"}</span>,
              s?.connected ? s.peer ?? "–" : <span className="text-muted">Not connected</span>,
              s?.peerName ?? "–",
              s?.connected ? since(s.connectedSince) : "–",
            ];
          })}
        />
      </Section>

      {stream && (
        <>
          <div className="grid grid-cols-6 gap-3">
            <Tile label="Type">{stream.kind} · {stream.services.length} service{stream.services.length === 1 ? "" : "s"}</Tile>
            <Tile label="TS ID / network ID">{stream.tsId ?? "–"} / {stream.networkId ?? "–"}</Tile>
            <Tile label="TS bitrate">{rate(stream.bitrateMbps)}</Tile>
            <Tile label="PIDs">{stream.pids.length}</Tile>
            <Tile label="Encryption (CA)">{scrambled ? "Scrambled" : "Clear"}</Tile>
            <Tile label="CC / TEI errors" bad={cc + stream.transportErrors > 0}>{cc} / {stream.transportErrors}</Tile>
          </div>

          <Section title="Services">
            <Table
              head={["ID", "Name", "Provider", "Type", "PMT PID", "PCR PID", "Bitrate"]}
              right={[6]}
              rows={stream.services.map((s) => [
                s.id, <span className="font-medium">{s.name || "–"}</span>, s.provider || "–", s.typeName || "–",
                s.pmtPid ?? "–", s.pcrPid ?? "–", rate(s.bitrateMbps),
              ])}
            />
          </Section>

          <Section title="PIDs">
            <Table
              head={["PID", "Hex", "Type", "Description", "Language", "Service", "CC errors", "Bitrate"]}
              right={[6, 7]}
              rows={stream.pids.map((p) => [
                p.pid, <span className="text-muted">{hex(p.pid)}</span>,
                <>{KIND[p.kind]}{p.pcr && <span className="ml-1 text-xs text-muted">PCR</span>}{p.scrambled && <span className="ml-1 text-xs text-warn">scrambled</span>}</>,
                p.description, p.language ?? "–", p.services.join(", ") || "–",
                <span className={p.discontinuities ? "font-semibold text-bad" : ""}>{p.discontinuities}</span>,
                rate(p.bitrateMbps),
              ])}
            />
          </Section>

          <Section title="PSI/SI tables">
            <Table
              head={["Table", "PID", "Version", "Repetition"]}
              right={[3]}
              rows={stream.tables.map((t) => [t.name, t.pid, t.version ?? "–", t.repetitionMs != null ? `${t.repetitionMs} ms` : "–"])}
            />
          </Section>
        </>
      )}
    </div>
  );
}
