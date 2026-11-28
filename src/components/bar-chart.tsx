/** Biểu đồ cột SVG đơn giản, không phụ thuộc thư viện ngoài. */
export function BarChart({
  data,
  series,
  height = 180,
}: {
  data: { label: string; values: number[] }[];
  series: { name: string; color: string }[];
  height?: number;
}) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const groupW = 100 / data.length;
  const barW = (groupW * 0.7) / series.length;
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs text-slate-500">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between pb-5 text-right text-[10px] text-slate-400" style={{ height }}>
          {[...ticks].reverse().map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className="flex-1">
          <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height: height - 20 }} role="img">
            {ticks.map((t) => (
              <line key={t} x1="0" x2="100" y1={(height - 20) * (1 - t / top)} y2={(height - 20) * (1 - t / top)} stroke="#eef2f7" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
            ))}
            {data.map((d, i) =>
              d.values.map((v, j) => {
                const h = ((height - 20) * v) / top;
                return (
                  <rect key={`${i}-${j}`} x={i * groupW + groupW * 0.15 + j * barW} y={height - 20 - h} width={barW * 0.92} height={h} fill={series[j].color} rx="0.4">
                    <title>{`${d.label} · ${series[j].name}: ${v}`}</title>
                  </rect>
                );
              }),
            )}
          </svg>
          <div className="flex text-[10px] text-slate-400">
            {data.map((d) => (
              <span key={d.label} className="flex-1 truncate text-center">{d.label}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function niceTicks(max: number): number[] {
  const step = max <= 4 ? 1 : Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
  const out: number[] = [];
  for (let v = 0; v <= max + step - 1e-9; v += step) out.push(Math.round(v));
  if (out.length < 2) out.push(step);
  return out;
}
