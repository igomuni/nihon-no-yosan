import { useLayoutEffect, useRef, useState } from 'react';
import { formatSen } from '@nihon-no-yosan/core';

/**
 * 年度推移のグラフ（SVG）。項・事項・目・RS の詳細で使う。値は直接ラベルで示し、同じ値は詳細の表にある。
 */
const sen = (yen: number): string => formatSen(yen / 1000);
const ink = 'fill-neutral-800 dark:fill-neutral-100';
const muted = 'fill-neutral-500';

/** 年度推移の系列。色は段階ごとに固定（概算要求 = 青、政府案 = 橙、補正後 = 水色、決算 = 黄。パレットの検証済みの 1〜4 番）。色だけに頼らず、印の形も変える（円・四角・ひし形・三角） */
export const TREND_SERIES = [
  { key: 'request', label: '概算要求', stroke: 'stroke-[#2a78d6] dark:stroke-[#3987e5]', fill: 'fill-[#2a78d6] dark:fill-[#3987e5]', shape: 'circle' },
  { key: 'budget', label: '政府案', stroke: 'stroke-[#eb6834] dark:stroke-[#d95926]', fill: 'fill-[#eb6834] dark:fill-[#d95926]', shape: 'square' },
  { key: 'revised', label: '補正後', stroke: 'stroke-[#1baf7a] dark:stroke-[#199e70]', fill: 'fill-[#1baf7a] dark:fill-[#199e70]', shape: 'diamond' },
  { key: 'spent', label: '決算（支出済）', stroke: 'stroke-[#eda100] dark:stroke-[#c98500]', fill: 'fill-[#eda100] dark:fill-[#c98500]', shape: 'triangle' },
] as const;
export type TrendSeriesKey = (typeof TREND_SERIES)[number]['key'];
/** 繰越額の棒（折れ線と同じ目盛り）。折れ線の 4 色とは別の色（紫 = 翌年度繰越、灰 = 前年度繰越） */
export const CARRY_BARS = [
  { key: 'carriedIn', label: '前年度繰越', fill: 'fill-[#9aa3b2] dark:fill-[#6b7385]', swatch: 'bg-[#9aa3b2] dark:bg-[#6b7385]' },
  { key: 'carried', label: '翌年度繰越', fill: 'fill-[#8f6fe0] dark:fill-[#7d5fd0]', swatch: 'bg-[#8f6fe0] dark:bg-[#7d5fd0]' },
] as const;
export type CarryKey = (typeof CARRY_BARS)[number]['key'];
export type TrendPoint = { year: number } & Record<TrendSeriesKey, number | undefined> & Partial<Record<CarryKey, number | undefined>>;

function Mark({ shape, x, y, className }: { shape: (typeof TREND_SERIES)[number]['shape']; x: number; y: number; className: string }) {
  const r = 4.5;
  const common = { className: `${className} stroke-white dark:stroke-neutral-900`, strokeWidth: 1.5 };
  if (shape === 'circle') return <circle cx={x} cy={y} r={r} {...common} />;
  if (shape === 'square') return <rect x={x - r + 0.5} y={y - r + 0.5} width={2 * r - 1} height={2 * r - 1} rx={1} {...common} />;
  if (shape === 'diamond') return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`} {...common} />;
  return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}`} {...common} />;
}

/** 1 年度あたりの最小の幅（px）。年度が多くて右ペインに入りきらないときは、グラフを横にスクロールする */
export const TREND_MIN_COL_PX = 44;
const H = 230, TOP = 12, BOTTOM = 30, AXIS_W = 74, RIGHT = 14, DEFAULT_BOX_W = 560;

/**
 * グラフの横幅（px）。入れ物の幅（`boxW`、縦軸の目盛りの分を含む）に合わせて広げ、年度ごとの最小の幅（`TREND_MIN_COL_PX`）に足りないときは、その幅にする（はみ出た分は横スクロール）。
 * 返す値は、縦軸の目盛りを除いた、描く部分（スクロールする部分）の幅。
 */
export function trendPlotWidth(years: number, boxW: number): number {
  return Math.max(boxW - AXIS_W, years * TREND_MIN_COL_PX + RIGHT);
}

/**
 * 項の年度推移（折れ線）。横軸は、確定した対応でたどれた年度（連続）、縦軸は円（0 から。1 本の軸）。値が無い年度は、線をつながず（補間しない）、印も置かない。
 * 印は 1 つずつ、値をツールチップ（title）に持つ。線の太さは 2px。選んだ年度は、縦の破線。年度の列（横軸の年と、その上の帯）を押すと、その年度に移る（`onSelect`）。
 * 繰越額（前年度繰越・翌年度繰越）の値がある年度があれば、年度ごとの棒（0 から）を線の後ろに描く。棒も線も、左の同じ金額の目盛り（右の目盛りは置かない。2 つの目盛りでは、どの額がどちらの目盛りか見分けにくいため）。
 * このとき年度は、棒がはみ出さないよう、列の中央に置く。
 * 縦軸の目盛りは左に固定し、年度の部分だけが横にスクロールする。1 年度の幅は `TREND_MIN_COL_PX` 以上で、入りきらないときは、はじめは右端（新しい年度）を見せる。
 */
export function TrendChart({ points, current, onSelect, series, labels }: { points: readonly TrendPoint[]; current: number; onSelect?: (year: number) => void; /** 描く系列。省略すると 4 つすべて（事項は決算が無いので、決算を除く） */ series?: readonly TrendSeriesKey[]; /** 系列の名前を変える（RS は、政府案 = 当初予算、補正後 = 歳出予算現額、決算 = 執行額）。繰越額の棒は、同じ名前 */ labels?: Partial<Record<TrendSeriesKey, string>> }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(DEFAULT_BOX_W);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = (): void => { if (el.clientWidth > 0) setBoxW(el.clientWidth); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // はじめ（項目や年度の範囲が変わったとき）は、右端（新しい年度）を見せる
  const span = `${points[0]?.year ?? ''}-${points.length}`;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [span, boxW]);

  const shown = TREND_SERIES.filter(s => !series || series.includes(s.key)).map(s => ({ ...s, label: labels?.[s.key] ?? s.label }));
  const bars = CARRY_BARS.filter(b => points.some(p => p[b.key] !== undefined));
  const W = trendPlotWidth(points.length, boxW);
  const plotW = W - RIGHT, plotH = H - TOP - BOTTOM;
  const max = Math.max(1, ...points.flatMap(p => [...shown, ...bars].map(s => p[s.key] ?? 0)));
  // 年度の左右に半列ずつの余白を取る（端の印や年の文字が切れないように。棒のときも同じ）
  const colW = plotW / Math.max(1, points.length);
  const x = (i: number): number => colW * (i + 0.5);
  const barW = Math.min(16, colW * 0.3);
  const barH = (v: number): number => (v > 0 ? Math.max(2, (v / max) * plotH) : 0);
  const y = (v: number): number => TOP + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const curIdx = points.findIndex(p => p.year === current);
  return (
    <figure className="m-0">
      <div ref={boxRef} className="flex">
        <svg width={AXIS_W} height={H} aria-hidden="true" className="block shrink-0">
          {ticks.map(t => (
            <text key={t} x={AXIS_W - 6} y={y(t) + 3.5} textAnchor="end" className={`${muted} text-[10px] tabular-nums`}>{t === 0 ? '0' : sen(t)}</text>
          ))}
        </svg>
        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto" data-trend-scroll="">
          <svg width={W} height={H} role="img" aria-label={`年度推移: ${[...shown.map(s => `${s.label} ${points.map(p => `${p.year}年度 ${p[s.key] === undefined ? '値なし' : sen(p[s.key]!)}`).join('、')}`), ...bars.map(b => `${b.label}（棒） ${points.map(p => `${p.year}年度 ${p[b.key] === undefined ? '値なし' : sen(p[b.key]!)}`).join('、')}`)].join('。')}`} className="block">
            {ticks.map(t => (
              <line key={t} x1={0} x2={plotW} y1={y(t)} y2={y(t)} className="stroke-neutral-200 dark:stroke-neutral-700" />
            ))}
            {points.map((p, i) => bars.map((b, k) => {
              const v = p[b.key];
              if (v === undefined) return null;
              const h = barH(v), bx = x(i) + (k - bars.length / 2) * (barW + 1);
              return (
                <g key={`bar-${p.year}-${b.key}`}>
                  <title>{`${p.year}年度 ${b.label}: ${v.toLocaleString('ja-JP')} 円`}</title>
                  {h > 0 && <rect x={bx} y={TOP + plotH - h} width={barW} height={h} rx={3} className={`${b.fill} opacity-80`} />}
                  {h > 0 && <rect x={bx} y={TOP + plotH - Math.min(h, 3)} width={barW} height={Math.min(h, 3)} className={`${b.fill} opacity-80`} />}
                </g>
              );
            }))}
            {curIdx >= 0 && <line x1={x(curIdx)} x2={x(curIdx)} y1={TOP} y2={H - BOTTOM} strokeDasharray="4 3" className="stroke-neutral-400" />}
            {onSelect && points.map((p, i) => {
              return (
                <g key={`pick-${p.year}`} role="button" tabIndex={0} aria-label={`${p.year}年度を開く`} className="cursor-pointer outline-none [&:focus-visible>rect]:fill-emerald-500/20 [&:hover>rect]:fill-neutral-500/10" onClick={() => onSelect(p.year)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.year); } }}>
                  <title>{`${p.year}年度を開く${bars.length > 0 ? `（${bars.map(b => `${b.label} ${p[b.key] === undefined ? '値なし' : sen(p[b.key]!)}`).join('、')}）` : ''}`}</title>
                  <rect x={x(i) - colW / 2} y={TOP} width={colW} height={H - TOP} fill="transparent" />
                </g>
              );
            })}
            {points.map((p, i) => (
              <text key={p.year} x={x(i)} y={H - BOTTOM + 16} textAnchor="middle" className={`pointer-events-none ${p.year === current ? ink : muted} text-[10px] ${p.year === current ? 'font-semibold' : ''}`}>{colW < 40 ? `'${String(p.year).slice(2)}` : p.year}</text>
            ))}
            {shown.map(s => {
              // 値のある年度が続く区間ごとに線を引く（値の無い年度をまたいで結ばない）
              const runs: number[][] = [];
              points.forEach((p, i) => { if (p[s.key] === undefined) return; const last = runs[runs.length - 1]; if (last && last[last.length - 1] === i - 1) last.push(i); else runs.push([i]); });
              return (
                <g key={s.key}>
                  {runs.filter(r => r.length > 1).map(r => <polyline key={r[0]} points={r.map(i => `${x(i)},${y(points[i]![s.key]!)}`).join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" className={s.stroke} />)}
                  {points.map((p, i) => (p[s.key] === undefined ? null : (
                    <g key={p.year}>
                      <title>{`${p.year}年度 ${s.label}: ${p[s.key]!.toLocaleString('ja-JP')} 円`}</title>
                      <circle cx={x(i)} cy={y(p[s.key]!)} r={10} fill="transparent" />
                      <Mark shape={s.shape} x={x(i)} y={y(p[s.key]!)} className={s.fill} />
                    </g>
                  )))}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {shown.map(s => (
          <li key={s.key} className="flex items-center gap-1.5">
            <svg width="16" height="12" aria-hidden="true"><line x1="0" x2="16" y1="6" y2="6" strokeWidth={2} className={s.stroke} /><Mark shape={s.shape} x={8} y={6} className={s.fill} /></svg>
            <span>{s.label}</span>
          </li>
        ))}
        {bars.map(b => (
          <li key={b.key} className="flex items-center gap-1.5">
            <span className={`inline-block h-2.5 w-3 rounded-sm opacity-80 ${b.swatch}`} aria-hidden="true" />
            <span>{b.label}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
