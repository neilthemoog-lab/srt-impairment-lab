import { Button, Status } from "./ui";

export function Header({
  running, online, simulated, onToggle,
}: {
  running: boolean;
  online: boolean;
  simulated: boolean;
  onToggle: () => void;
}) {
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex h-[60px] max-w-[1024px] items-center justify-between px-10">
        <div className="flex items-center gap-3">
          <svg width="34" height="22" viewBox="0 0 34 22" fill="none" aria-hidden>
            <path d="M1 11h7l3-8 6 16 4-12 2 4h10" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="leading-tight">
            <div className="text-[17px] font-semibold text-ink">SRT Impair</div>
            <div className="text-xs text-muted">
              Network impairment utility{simulated && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-warn">SIMULATED DATA</span>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-7">
          {!online ? (
            <Status tone="red">Backend offline</Status>
          ) : running ? (
            <Status tone="green">Running</Status>
          ) : (
            <Status tone="grey">Stopped</Status>
          )}
          <Button onClick={onToggle} disabled={!online} className="w-[86px]">
            {running ? (
              <>
                <span className="h-2.5 w-2.5 rounded-[2px] bg-ink-soft" /> Stop
              </>
            ) : (
              <>
                <svg className="h-3 w-3 text-ok" viewBox="0 0 12 12" fill="currentColor"><path d="M2 1l9 5-9 5z" /></svg> Start
              </>
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
