import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { LabConfig, LabState, LogEntry, Scenario, StatsSample, StreamInfo } from "./api/types";

const HISTORY = 60;
const MAX_LOGS = 500;

export function useLab() {
  const [state, setState] = useState<LabState | null>(null);
  const [draft, setDraft] = useState<LabConfig | null>(null);
  const [stats, setStats] = useState<StatsSample[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stream, setStream] = useState<StreamInfo | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getLogs().then(setLogs).catch(() => {});
    api.getScenarios().then(setScenarios).catch(() => {});
    return api.subscribe(
      (m) => {
        if (m.type === "state") {
          setState(m.data);
          // keep unsaved edits, otherwise follow the server
          setDraft((d) => (d === null || !dirtyRef.dirty ? structuredClone(m.data.config) : d));
        } else if (m.type === "stats") {
          setStats((s) => [...s.slice(-(HISTORY - 1)), m.data]);
        } else if (m.type === "stream") {
          setStream(m.data);
        } else {
          setLogs((l) => [...l.slice(-(MAX_LOGS - 1)), m.data]);
        }
      },
      setOnline,
    );
  }, []);

  const dirty = useMemo(
    () => !!state && !!draft && JSON.stringify(state.config) !== JSON.stringify(draft),
    [state, draft],
  );
  dirtyRef.dirty = dirty;

  const run = useCallback(async (p: Promise<LabState>) => {
    try {
      setError(null);
      const s = await p;
      setState(s);
      return s;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  const actions = useMemo(
    () => ({
      apply: async (cfg: LabConfig) => {
        dirtyRef.dirty = false;
        const s = await run(api.applyConfig(cfg));
        if (s) setDraft(structuredClone(s.config));
      },
      revert: () => state && setDraft(structuredClone(state.config)),
      setRunning: (r: boolean) => run(api.setRunning(r)),
      setBypass: (b: boolean) => run(api.setBypass(b)),
      outage: (leg: "in" | "out", seconds: number) => run(api.triggerOutage(leg, seconds)),
      runScenario: (id: string) => run(api.runScenario(id)),
      stopScenario: () => run(api.stopScenario()),
      saveScenario: async (s: Scenario) => setScenarios(await api.saveScenario(s)),
      clearLogs: () => setLogs([]),
      exportBundle: () => api.exportBundle(),
    }),
    [run, state],
  );

  return { state, draft, setDraft, dirty, stats, logs, stream, scenarios, online, error, ...actions };
}

const dirtyRef = { dirty: false };
