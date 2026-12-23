// Talks to the real backend.
//   REST under /api, live feed on /api/ws (JSON ServerMessage frames).
import type { ExportBundle, LabApi, LabConfig, LabState, Leg, LogEntry, Scenario, ServerMessage } from "./types";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  // absolute, because fetch rejects relative URLs on a page opened as https://user:pass@host/
  const r = await fetch(`${location.origin}/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json() as Promise<T>;
}

export class HttpApi implements LabApi {
  getState() { return call<LabState>("GET", "/state"); }
  applyConfig(config: LabConfig) { return call<LabState>("PUT", "/config", config); }
  setRunning(running: boolean) { return call<LabState>("POST", running ? "/start" : "/stop"); }
  setBypass(enabled: boolean) { return call<LabState>("PUT", "/bypass", { enabled }); }
  triggerOutage(leg: Leg, seconds: number) { return call<LabState>("POST", "/outage", { leg, seconds }); }
  getScenarios() { return call<Scenario[]>("GET", "/scenarios"); }
  saveScenario(s: Scenario) { return call<Scenario[]>("PUT", `/scenarios/${encodeURIComponent(s.id)}`, s); }
  runScenario(id: string) { return call<LabState>("POST", `/scenarios/${encodeURIComponent(id)}/run`); }
  stopScenario() { return call<LabState>("POST", "/scenarios/stop"); }
  getLogs() { return call<LogEntry[]>("GET", "/logs"); }
  exportBundle() { return call<ExportBundle>("GET", "/export"); }

  subscribe(onMessage: (m: ServerMessage) => void, onStatus: (c: boolean) => void) {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: number | undefined;
    const open = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      ws.onopen = () => onStatus(true);
      ws.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMessage);
      ws.onclose = () => {
        onStatus(false);
        if (!closed) retry = window.setTimeout(open, 2000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      ws?.close();
    };
  }
}
