import { useState } from "react";
import type { LegStats, SrtEndpoint } from "../api/types";
import { Button, Field, NumberInput, PanelHeader, Segmented, Select, TextInput } from "./ui";

export function SrtPanel({
  title, role, endpoint, stats, onChange,
}: {
  title: string;
  role: "input" | "output";
  endpoint: SrtEndpoint;
  stats: LegStats | undefined;
  onChange: (e: SrtEndpoint) => void;
}) {
  const [show, setShow] = useState(false);
  const set = (p: Partial<SrtEndpoint>) => onChange({ ...endpoint, ...p });
  const peer = role === "input" ? "encoder" : "decoder";
  const pwOk = endpoint.passphrase === "" || (endpoint.passphrase.length >= 10 && endpoint.passphrase.length <= 79);

  return (
    <div className="flex flex-col gap-4 p-5">
      <PanelHeader
        title={title}
        note={stats?.connected ? `Connected to ${stats.peer ?? peer}${stats.peerName ? ` (${stats.peerName})` : ""}` : `No ${peer} connected`}
      />
      <div className="flex items-center gap-4">
        <Segmented
          value={endpoint.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: "listener", label: `Listener (${peer} calls the lab)` },
            { value: "caller", label: `Caller (lab calls the ${peer})` },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-3">
        {endpoint.mode === "caller" ? (
          <Field label={`${peer[0].toUpperCase() + peer.slice(1)} address`}>
            {(id) => <TextInput id={id} value={endpoint.host} placeholder="203.0.113.10 or host name" onChange={(host) => set({ host: host.trim() })} />}
          </Field>
        ) : (
          <Field label="Listen address">{(id) => <TextInput id={id} value="0.0.0.0 (all)" disabled onChange={() => {}} />}</Field>
        )}
        <Field label={endpoint.mode === "caller" ? `${peer[0].toUpperCase() + peer.slice(1)} port` : "UDP port"}>
          {(id) => <NumberInput id={id} value={endpoint.port} min={1} max={65535} step={1} onChange={(v) => set({ port: v ?? 1 })} />}
        </Field>
        <Field
          label="Latency (ms)"
          hint={stats?.negotiatedLatencyMs != null ? `Negotiated: ${stats.negotiatedLatencyMs} ms (the higher of both ends)` : "SRT uses the higher of the two ends' values"}
        >
          {(id) => <NumberInput id={id} value={endpoint.latencyMs} min={20} max={8000} step={10} onChange={(v) => set({ latencyMs: v ?? 120 })} />}
        </Field>
        <Field label="Key length" hint={role === "input" ? "Chosen by the encoder, which is the sender" : undefined}>
          {(id) => (
            <Select id={id} value={String(endpoint.pbkeylen) as "16" | "24" | "32"} onChange={(v) => set({ pbkeylen: Number(v) as 16 | 24 | 32 })}
              disabled={endpoint.passphrase === "" || role === "input"}
              options={[{ value: "16", label: "AES-128" }, { value: "24", label: "AES-192" }, { value: "32", label: "AES-256" }]} />
          )}
        </Field>
        <div className="col-span-2">
          <Field label="Passphrase" hint={pwOk ? "Leave empty for no encryption. 10 to 79 characters." : <span className="text-bad">Must be 10 to 79 characters</span>}>
            {(id) => (
              <div className="flex gap-2">
                <div className="flex-1">
                  <TextInput id={id} type={show ? "text" : "password"} value={endpoint.passphrase} placeholder="No encryption" onChange={(passphrase) => set({ passphrase })} />
                </div>
                <Button onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button>
              </div>
            )}
          </Field>
        </div>
      </div>
      <p className="text-xs text-muted">Applying a change to this leg restarts it, so the {peer} reconnects.</p>
    </div>
  );
}
