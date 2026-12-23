import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "../api/types";
import { Button, PanelHeader, Segmented, cx } from "./ui";

const LEVEL = { info: "text-muted", warn: "text-warn", error: "text-bad" } as const;
const time = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour12: false });

export function LogsPanel({ logs, onClear }: { logs: LogEntry[]; onClear: () => void }) {
  const [level, setLevel] = useState<"all" | "warn" | "error">("all");
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const shown = logs.filter((l) => level === "all" || l.level === "error" || (level === "warn" && l.level === "warn"));

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown.length, follow]);

  const download = () => {
    const text = logs.map((l) => `${new Date(l.t).toISOString()} ${l.level.toUpperCase().padEnd(5)} ${l.source}: ${l.message}`).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `srt-impair-log-${new Date().toISOString().slice(0, 19).replace(/:/g, "")}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex flex-col gap-3 p-5">
      <PanelHeader title="Event log" note={`${shown.length} of ${logs.length} entries`} />
      <div className="flex items-center gap-3">
        <Segmented value={level} onChange={setLevel} options={[
          { value: "all", label: "All" },
          { value: "warn", label: "Warnings and errors" },
          { value: "error", label: "Errors" },
        ]} />
        <label className="ml-2 inline-flex items-center gap-2 text-[13px] text-ink-soft">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
        </label>
        <div className="ml-auto flex gap-2">
          <Button onClick={download} disabled={!logs.length}>Download</Button>
          <Button variant="ghost" onClick={onClear}>Clear view</Button>
        </div>
      </div>
      <div ref={box} className="h-[340px] overflow-auto rounded-md border border-line bg-slate-50/60 p-3 font-mono text-[12px] leading-5">
        {shown.length === 0 && <div className="text-muted">No entries</div>}
        {shown.map((l, i) => (
          <div key={i} className="flex gap-3 whitespace-pre-wrap">
            <span className="shrink-0 text-slate-400">{time(l.t)}</span>
            <span className={cx("w-11 shrink-0 uppercase", LEVEL[l.level])}>{l.level}</span>
            <span className="w-24 shrink-0 text-ink-soft">{l.source}</span>
            <span className={cx(l.level === "info" ? "text-ink" : LEVEL[l.level])}>{l.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
