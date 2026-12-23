export interface Series {
  name: string;
  color: string;
  values: number[];
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return ([1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((s) => n <= s) ?? 10) * p;
}

const fmt = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(v < 10 ? 1 : 0)}`);

export function LineChart({
  series, points = 60, height = 56, unit = "", min = 0,
}: {
  series: Series[];
  points?: number;
  height?: number;
  unit?: string;
  min?: number;
}) {
  const W = 600;
  const all = series.flatMap((s) => s.values);
  const max = niceMax(Math.max(min, ...all, 0));
  const y = (v: number) => height - (Math.max(0, v) / max) * (height - 2) - 1;
  const x = (i: number, n: number) => ((points - n + i) / (points - 1)) * W;

  return (
    <div>
      <div className="flex gap-3">
        <div className="flex w-10 flex-col justify-between text-right text-[11px] leading-none text-muted" style={{ height }}>
          <span>{fmt(max)} {unit}</span>
          <span>{fmt(max / 2)} {unit}</span>
          <span>0 {unit}</span>
        </div>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="flex-1" style={{ height }}>
          {[0, 0.5, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={1 + f * (height - 2)} y2={1 + f * (height - 2)} stroke="#e2e8f0" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          {series.map((s) =>
            s.values.length > 1 ? (
              <polyline
                key={s.name}
                fill="none"
                stroke={s.color}
                strokeWidth="1.75"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                points={s.values.map((v, i) => `${x(i, s.values.length).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}
              />
            ) : null,
          )}
        </svg>
      </div>
      <div className="mt-2 ml-13 flex gap-5 text-[11px] text-ink-soft">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}
