import { useMemo } from 'react';
import { RS_AMOUNTS, RS_CARRY_OUT_NOTE, RS_OLD_LINK_BASIS_LABEL, RS_OLD_ONLY_NOTE, RS_OLD_SOURCE, RS_SPENT_UNFILLED_NOTE, formatSen, rsAmountShown, type LifecycleKou, type RsIndex } from '@nihon-no-yosan/core';
import { useYearKeys } from '../components/useListKeys.ts';
import { TrendChart, type TrendPoint } from './charts.tsx';
import { kouTitle, num, td, th } from './shared.ts';

const yen = (v: number | null): string => (v === null ? '—' : v === 0 ? '0円' : formatSen(v / 1000));
const undef = (v: number | null): number | undefined => (v === null ? undefined : v);

/**
 * RS の事業の詳細（右ペイン。中ペインが「RS」のとき）。選んだ事業の、予算・執行の年度推移（グラフと表）と、選んだ年度に結べた予算書の項・目。
 * 値の無い所は「—」（0 とは別）。項に結べた行が無い事業・年度は、その旨を出す。
 */
export function RsDetail({ rs, loading, failed, id, year, kouOf, onYear, onOpenKou }: {
  rs: RsIndex | null;
  loading: boolean;
  failed: boolean;
  /** 選んだ事業の予算事業 ID。選んでいなければ null */
  id: string | null;
  /** 中ペインで選んでいる予算年度 */
  year: number;
  /** 項の id → 項 */
  kouOf: ReadonlyMap<string, LifecycleKou>;
  /** 別の予算年度に移る（中ペインの年度も移る） */
  onYear: (year: number) => void;
  /** 予算書の項を、項の一覧・詳細で開く */
  onOpenKou: (kou: LifecycleKou) => void;
}) {
  const idx = rs && id !== null ? rs.indexOf.get(id) : undefined;
  const rows = useMemo(() => (rs && idx !== undefined ? rs.amountsOf.get(idx) ?? [] : []), [rs, idx]);
  const years = useMemo(() => rows.map(r => r[1]), [rows]);
  useYearKeys(years, idx === undefined ? null : year, onYear);
  const points = useMemo<TrendPoint[]>(() => rows.map(r => ({ year: r[1], request: undefined, budget: undef(rsAmountShown(rs!, r, 'initial')), revised: undef(rsAmountShown(rs!, r, 'current')), spent: undef(rsAmountShown(rs!, r, 'spent')), carriedIn: undef(rsAmountShown(rs!, r, 'carryIn')), carried: undef(rsAmountShown(rs!, r, 'carryOut')) })), [rows, rs]);
  if (failed) return <p className="p-4 text-xs text-red-700">RS の事業の読み込みに失敗しました（<code>npm run build:data</code> で作る）。</p>;
  if (loading || !rs) return <p className="p-4 text-xs text-neutral-500">RS の事業を読み込み中…</p>;
  if (idx === undefined) return <p className="p-4 text-xs text-neutral-500">一覧から事業を選んでください。</p>;
  const [, name, ministry, bureau, major] = rs.data.jigyo[idx]!;
  // 選んだ年度に結べた項・目（項ごと）
  const links = rs.linksOf.get(`${idx}|${year}`) ?? [];
  const byKou = new Map<number, typeof links[number][]>();
  for (const l of links) (byKou.get(l[2]) ?? byKou.set(l[2], []).get(l[2])!).push(l);
  const hasYear = years.includes(year);
  const oldOnly = rs.oldOnly.has(idx);
  const oldNote = (y: number): string | null => {
    const ref = rs.oldRefOf.get(`${idx}|${y}`);
    if (!ref) return null;
    const [, , edition, number, refMinistry, refName] = ref;
    return `FY${y} は、${RS_OLD_SOURCE}の ${edition} 年度版の値（旧事業番号 ${refMinistry || ministry} ${number}${refName ? `、事業名「${refName}」` : ''}）。元は百万円単位。翌年度繰越は、昔の DB の欄の値`;
  };
  const oldYearsOf = rows.filter(r => rs.oldRefOf.has(`${idx}|${r[1]}`)).map(r => r[1]);
  return (
    <div className="flex flex-col gap-5 p-4 text-xs">
      <div>
        <p className="text-[11px] text-neutral-500">{ministry}{bureau ? ` › ${bureau}` : ''} · {oldOnly ? <span title={RS_OLD_ONLY_NOTE}>昔のレビューのみ（{(id ?? '').replace(/^旧(\d{4})-.*$/u, '$1')} 年度版が最後）</span> : <>予算事業 ID {id}</>}</p>
        <h2 className="text-base font-semibold">{name}</h2>
        {oldYearsOf.length > 0 && <p className="mt-0.5 text-[11px] text-neutral-500">FY{oldYearsOf[0]}〜FY{oldYearsOf[oldYearsOf.length - 1]} は昔の行政事業レビュー（行革事務局の主要事項のデータベース）の値{oldOnly ? '' : '。版をまたいで、確かなつなぎだけで同じ事業とした'}（年度の行の「旧」に、元の版と番号）。</p>}
        {major && <p className="mt-0.5 text-[11px] text-neutral-500">主要経費: {major.split('|').join('、')}</p>}
      </div>

      <section className="flex flex-col gap-2" aria-label="予算・執行の年度推移">
        <h3 className="font-semibold" title="RS の予算・執行のサマリ（合計）。2021〜2023 年度は、行革事務局のデータベースから移行したデータで、元が百万円単位のため、正確な額と一致しないことがある。2020 年度以前は、昔の行政事業レビュー（行革事務局の主要事項のデータベース）の値で、元が百万円単位">予算・執行の年度推移</h3>
        <TrendChart points={points} current={year} onSelect={onYear} series={['budget', 'revised', 'spent']} labels={{ budget: '当初予算', revised: '歳出予算現額', spent: '執行額' }} />
      </section>

      <section className="flex flex-col gap-2" aria-label="年度の表">
        <h3 className="font-semibold">年度ごとの額</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left">
                <th className={th}>年度</th>
                {RS_AMOUNTS.map(m => <th key={m.key} title={m.key === 'carryOut' ? RS_CARRY_OUT_NOTE : undefined} className={`${th} whitespace-nowrap text-right`}>{m.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const selected = r[1] === year;
                return (
                  <tr
                    key={r[1]}
                    tabIndex={0}
                    aria-selected={selected}
                    title={selected ? undefined : `FY${r[1]} に移る`}
                    onClick={() => { if (!selected) onYear(r[1]); }}
                    onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !selected) { e.preventDefault(); onYear(r[1]); } }}
                    className={`border-t border-neutral-100 dark:border-neutral-800 ${selected ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/60'}`}
                  >
                    <td className={`${td} whitespace-nowrap ${selected ? 'font-semibold' : ''}`} title={oldNote(r[1]) ?? undefined}>FY{r[1]}{oldNote(r[1]) && <span className="ml-1 rounded bg-neutral-100 px-1 text-[10px] font-normal text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">旧</span>}</td>
                    {RS_AMOUNTS.map(m => {
                      const v = rsAmountShown(rs, r, m.key);
                      const why = m.key === 'spent' && rs.spentUnfilled.has(r[1]) ? RS_SPENT_UNFILLED_NOTE : oldNote(r[1]) ? '値なし（昔の DB の欄が空か、その版に無い）' : '値なし（RS の欄が空）';
                      return <td key={m.key} className={`${num} ${v === null ? 'text-neutral-300 dark:text-neutral-600' : ''}`} title={v === null ? why : `${v.toLocaleString('ja-JP')} 円`}>{yen(v)}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-label="予算書の項・目">
        <h3 className="font-semibold">FY{year} の予算書の項・目</h3>
        {!hasYear && <p className="text-neutral-500">この事業は、FY{year} の RS のデータが無い。</p>}
        {hasYear && oldNote(year) && byKou.size > 0 && <p className="text-neutral-500">FY{year} は昔の行政事業レビューの予算内訳（当初予算の目）を、目名で予算書の項に結んだもの（項の欄が無いため）。目の行のツールチップに、結んだ手がかり。結べなかった目は出していない。</p>}
        {hasYear && oldNote(year) && byKou.size === 0 && <p className="text-neutral-500">{!rs.oldLinkYears.has(year) ? `FY${year} は昔の行政事業レビューの値で、この年度の予算内訳（目）か予算書のデータが無いので、項に結んでいない。` : 'FY' + year + ' は昔の行政事業レビューの値で、予算内訳の目名から、予算書の項を 1 つに決められなかった（その版に予算内訳の行が無い、目名が予算書に無い、同じ目名の項が複数ある、など）。'}</p>}
        {hasYear && !oldNote(year) && links.some(l => l[6]) && <p className="text-neutral-500">FY{year} の RS には項の記載が無いので、昔の行政事業レビュー（{year} 年度版）の予算内訳を、目名（2023 年度版は項名）で予算書の項に結んだもの。目の行のツールチップに、結んだ手がかり。</p>}
        {hasYear && !oldNote(year) && byKou.size === 0 && <p className="text-neutral-500">予算書の項に結べた行が無い（RS に項の記載が無い、予算書に同じ項が無い、同名の項が複数ある）。</p>}
        {[...byKou].map(([k, entries]) => {
          const kou = kouOf.get(rs.data.kous[k]!);
          return (
            <div key={k} className="rounded border border-neutral-200 p-2 dark:border-neutral-700">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{kou ? <><span className="text-[11px] font-normal text-neutral-500">{kouTitle(kou)} › </span>{kou.name}</> : rs.data.kous[k]}</p>
                {kou && <button type="button" onClick={() => onOpenKou(kou)} className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800">この項の詳細を開く</button>}
              </div>
              <table className="mt-1 w-full border-collapse">
                <thead><tr className="text-left"><th className={th}>目</th><th className={th}>予算種別</th><th className={`${th} text-right`}>予算額</th></tr></thead>
                <tbody>
                  {entries.map((l, i) => (
                    <tr key={i} className="border-t border-neutral-100 dark:border-neutral-800">
                      <td className={td} title={l[6] ? RS_OLD_LINK_BASIS_LABEL[l[6]] : undefined}>{l[3] || <span className="text-neutral-400">（目の記載なし）</span>}{l[6] === 'kouName' && <span className="ml-1 text-[10px] text-neutral-400">（項名）</span>}</td>
                      <td className={td}>{l[4] || <span className="text-neutral-400">—</span>}</td>
                      <td className={`${num} ${l[5] === null ? 'text-neutral-300 dark:text-neutral-600' : ''}`} title={l[5] === null ? '値なし' : `${l[5].toLocaleString('ja-JP')} 円`}>{yen(l[5])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </section>
    </div>
  );
}
