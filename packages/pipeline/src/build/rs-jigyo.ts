/**
 * RS の事業の一覧データ（`lifecycle` の画面の RS タブ）を作る。仕様: docs/guides/rs-tab.md
 *
 * 入力は、RS の CSV の版（`RsSource`）の列。古い版から新しい版の順に並べる（2025 年度版、2026 年度版）。同じものが複数の版にあるときは、新しい版を使う。
 * 事業: 1-2（事業概要等）から、予算事業 ID ごとに 1 件。同じ ID の行が複数あるとき（主要経費が複数あると行が分かれる）は、事業名・府省庁・局・庁が同じことを確かめ、主要経費を合わせる（違えば止まる）。事業名・府省庁・局・庁は、その ID が出てくる最も新しい版のもの。
 * 額: 2-1（サマリ）の、事業・予算年度ごとの合計の列（「…（一般会計・特別会計合計）」）。同じ事業・年度の合計の列に値のある行が複数あるときは、値が同じでなければ止まる。事業・予算年度ごとに、その行が出てくる最も新しい版のものを使う。
 *   2026-11-27 以降の版は、翌年度への繰越しの合計の列が無く、0 の値が空欄になる（0 と空欄は区別できない。どちらも null）。
 *   翌年度への繰越しは、同じ事業の**翌年度の「前年度から繰越し」**で代える（導出。旧の様式の列と、翌年度の前年度からの繰越しは、翌年度の行がある 17,241 件で一致した）。翌年度の行が無ければ null。
 * 項へのつなぎ: `rs-link.ts` で結べた行（`linked`）だけ。結べない事業も、事業の一覧には残る。事業・予算年度ごとに、2-2 の行がある最も新しい版のもの。
 * 昔の年度（2014〜2020）の項へのつなぎ: 予算書（`GkBook`）を渡したときだけ。その年度の版の予算内訳（2-2）の行を、目名で予算書の項に結ぶ（`rs-old-link.ts`）。
 */
import { gkLineage, gkLineageRowsOf, gkRsInfoOf, nameKey, type GkLineage, type Rec, type RsAmountRow, type RsGyoukakuRef, type RsJigyoData, type RsLinkEntry, type RsOldLinkBasis } from '@nihon-no-yosan/core';
import type { RsLinkRow } from './rs-link.ts';
import { buildGkMokuLink, gkBookIndex, type GkBook, type GkMokuLinkRow, type GkMokuStatus } from './rs-old-link.ts';

/** RS の CSV の 1 つの版から作った入力 */
export interface RsSource {
  /** 1-2 の行 */
  overview: readonly Rec[];
  /** 2-1 の行 */
  summary: readonly Rec[];
  /** 2-2 から作ったつなぎの行（`buildRsLink`） */
  links: readonly RsLinkRow[];
}

/** 昔の行政事業レビュー（`gyoukaku-v0`）の 1 つの版 */
export interface GkSource {
  edition: number;
  /** 1-2 の行 */
  overview: readonly Rec[];
  /** 2-1 の行 */
  summary: readonly Rec[];
  /** 2-2 の行（予算内訳。予算年度は版の年度）。予算書の項へのつなぎに使う（無ければ、その版の年度はつながない） */
  budget?: readonly Rec[];
}

/** 昔の年度の、予算書の項へのつなぎの数（`buildRsJigyo` の `oldLink`） */
export interface GkMokuLinkStats {
  /** 予算年度 → 状態 → [行数, 額（円）] */
  rows: Record<number, Partial<Record<GkMokuStatus, [number, number]>>>;
  /** 予算年度 → { 額のある事業, うち予算内訳の行がある事業, うち項に 1 つ以上結べた事業, 予算内訳の行がその年度の版に無い事業（系列にその版の行が無い） } */
  jigyo: Record<number, { total: number; withRows: number; linked: number; noReport: number }>;
  /**
   * RS の 2021〜2023 年度（`GK_RS_GAP_YEARS`）→ { RS の額のある事業, うち RS の 2-2 で項に結べた事業（昔の DB は使わない）, 残りのうち昔の DB の版の行がある事業, そのうち昔の DB の予算内訳で項に結べた事業 }。
   * 同じ年度の `rows` は、昔の DB の予算内訳を使った行だけを数える
   */
  rsYears: Record<number, { total: number; rsLinked: number; withReport: number; linked: number }>;
}

/**
 * RS の年度のうち、移行データで 2-2 の項がほとんど空の年度（`rs-link.md`）。RS の 2-2 で項に結べる行が 1 つも無い事業・年度に限り、
 * 同じ系列の昔の DB の、その年度の版の予算内訳を目名（2023 年度版は項の欄も）で結んで足す
 */
export const GK_RS_GAP_YEARS = [2021, 2022, 2023] as const;

/** 昔のデータから足す予算年度（2021 年度以降は RS のまま。2012・2013 年度は 2014 年度版にしかなく、その年度の事業がそろわないので足さない） */
export const GK_YEARS = [2014, 2015, 2016, 2017, 2018, 2019, 2020] as const;

/** 2-1 の合計の列（`RsAmountRow` の 2〜7・9 番目の並び。翌年度への繰越し（8 番目）は、この版の CSV に列が無いので、翌年度の前年度から繰越し（`CARRY_IN`）から導出する） */
const AMOUNT_COLS = [
  '当初予算(一般会計・特別会計合計)',
  '補正予算(一般会計・特別会計合計)',
  '前年度から繰越し(一般会計・特別会計合計)',
  '予備費等(一般会計・特別会計合計)',
  '計(一般会計・特別会計歳出予算現額合計)',
  '執行額(一般会計・特別会計合計)',
  '翌年度要求額(一般会計・特別会計合計)',
] as const;

/** 円の額。空欄は null。`30000000.0` のような小数点以下が 0 の形は整数に直す。それ以外の小数・文字は止まる */
function yenOf(s: string | undefined, where: string): number | null {
  const t = (s ?? '').replace(/[\s,]/g, '');
  if (t === '') return null;
  const m = /^(-?\d+)(?:\.0+)?$/.exec(t);
  if (!m) throw new Error(`額が整数でない: ${where} 「${s}」`);
  return Number(m[1]);
}

/** `AMOUNT_COLS` の中の、前年度から繰越しの位置 */
const CARRY_IN = 2;

interface JigyoInfo { name: string; ministry: string; bureau: string; major: string[] }

/** 1-2 の行を、予算事業 ID ごとの事業にする */
function jigyoOf(overview: readonly Rec[]): Map<string, JigyoInfo> {
  const byId = new Map<string, JigyoInfo>();
  for (const r of overview) {
    const id = r['予算事業ID'] ?? '';
    const cur = { name: r['事業名'] ?? '', ministry: r['府省庁'] ?? '', bureau: r['局・庁'] ?? '' };
    const prev = byId.get(id);
    if (!prev) byId.set(id, { ...cur, major: [] });
    else if (prev.name !== cur.name || prev.ministry !== cur.ministry || prev.bureau !== cur.bureau) throw new Error(`同じ予算事業 ID で、事業名・府省庁・局・庁が違う: ${id}`);
    const major = (r['主要経費'] ?? '').trim();
    const e = byId.get(id)!;
    if (major !== '' && !e.major.includes(major)) e.major.push(major);
  }
  return byId;
}

/** 2-1 の行を、`事業 ID|予算年度` ごとの額（`AMOUNT_COLS` の並び）にする */
function amountsOf(summary: readonly Rec[]): Map<string, (number | null)[]> {
  const out = new Map<string, (number | null)[]>();
  if (summary.length === 0) return out;
  const missing = AMOUNT_COLS.filter(c => !(c in summary[0]!));
  if (missing.length > 0) throw new Error(`2-1 に合計の列が無い（この版の様式ではない）: ${missing.join('、')}`);
  const seen = new Set<string>();
  for (const r of summary) {
    const id = r['予算事業ID'] ?? '';
    const y = r['予算年度'] ?? '';
    const vals = AMOUNT_COLS.map(c => yenOf(r[c], `${id} ${y} ${c}`));
    const filled = vals.some(v => v !== null);
    if (y === '') {
      // 予算年度の空の行は、事業の行だけ（予算が無い）。額があれば、どの年度か分からないので止まる
      if (filled) throw new Error(`2-1 の予算年度が空の行に額がある: ${id}`);
      continue;
    }
    const k = `${id}|${y}`;
    seen.add(k);
    if (!filled) continue;
    const prev = out.get(k);
    if (prev && prev.some((x, c) => x !== vals[c])) throw new Error(`同じ事業・年度の合計の行が、違う値で複数ある: ${id} ${y}`);
    out.set(k, vals);
  }
  for (const k of seen) if (!out.has(k)) out.set(k, AMOUNT_COLS.map(() => null));
  return out;
}

/** 昔のデータから足す事業・額（`buildRsJigyo` の中で使う） */
interface GkAdded {
  /** 昔の DB にだけある事業（系列の鍵 → 事業） */
  oldOnly: Map<string, JigyoInfo & { id: string }>;
  /** 系列の鍵 → 予算年度 → [額（`RsAmountRow` の 2〜9 番目）, 出どころ] */
  amounts: Map<string, Map<number, { vals: (number | null)[]; edition: number; number: string; ministry: string; name: string }>>;
  lineage: GkLineage;
}

/**
 * 昔の版の行を系列にまとめ、2014〜2020 年度の額を作る。
 * 年度 Y の額は、その年度を持つ最も新しい報告から: 後ろの版の行（つなぎを、強さを問わず、何段でもたどった先）が年度 Y を持てば、前の行の年度 Y は使わない（同じ事業の同じ年度を 2 度数えない）。
 * 額が全部 0 か空の年度の行は、その年度を持たないとみなす。
 * 翌年度への繰越しは、昔の DB の列（`旧DB:翌年度へ繰越し`）。翌年度要求額は、版の年度の行にだけあるので、系列の中の版 Y の行から取る。
 */
function gyoukakuAdded(gk: readonly GkSource[], rsSummaries: readonly (readonly Rec[])[]): GkAdded {
  const rows = gk.flatMap(s => gkLineageRowsOf(s.edition, s.overview, s.summary));
  const lineage = gkLineage(rows, gkRsInfoOf(rsSummaries));
  const overviewOf = new Map<string, Rec>();
  const summaryOf = new Map<string, Map<number, Rec>>();
  for (const s of gk) {
    for (const r of s.overview) overviewOf.set(`${s.edition}|${r['旧DB:シート行']}`, r);
    for (const r of s.summary) {
      // 額が全部 0 か空の年度は、その年度を持たないとみなす（新しい事業の、始まる前の年度の行など）。翌年度要求額だけの行も同じ
      if (AMOUNT_COLS.slice(0, 6).every(c => !yenOf(r[c], `旧DB ${s.edition} ${r['旧DB:シート行']} ${c}`))) continue;
      const k = `${s.edition}|${r['旧DB:シート行']}`;
      (summaryOf.get(k) ?? summaryOf.set(k, new Map()).get(k)!).set(Number(r['予算年度']), r);
    }
  }
  const nextOf = new Map<string, string[]>();
  for (const l of lineage.oldLinks) {
    const b = `${l.edition - 1}|${l.prevSheetRow}`;
    (nextOf.get(b) ?? nextOf.set(b, []).get(b)!).push(`${l.edition}|${l.sheetRow}`);
  }
  // 後ろの版（つなぎを、強さを問わず、何段でもたどった先）が持つ年度
  const laterYears = new Map<string, Set<number>>();
  const later = (k: string): Set<number> => {
    let s = laterYears.get(k);
    if (s) return s;
    s = new Set();
    for (const n of nextOf.get(k) ?? []) { for (const y of summaryOf.get(n)?.keys() ?? []) s.add(y); for (const y of later(n)) s.add(y); }
    laterYears.set(k, s);
    return s;
  };
  for (const k of [...lineage.seriesOf.keys()].sort((a, b) => Number(b.split('|')[0]) - Number(a.split('|')[0]))) later(k);
  const yen = (r: Rec | undefined, c: string, where: string): number | null => (r ? yenOf(r[c], `${where} ${c}`) : null);
  const amounts: GkAdded['amounts'] = new Map();
  for (const [key, series] of lineage.seriesOf) {
    const own = summaryOf.get(key);
    if (!own) continue;
    const [edition] = key.split('|').map(Number) as [number];
    const ov = overviewOf.get(key)!;
    for (const y of GK_YEARS) {
      const r = own.get(y);
      if (!r) continue;
      if (later(key).has(y)) continue;
      const where = `旧DB ${key} ${y}`;
      // 翌年度要求額: 系列の中の、版 Y の行の年度 Y
      const reqKey = (lineage.members.get(series) ?? []).find(k => k.startsWith(`${y}|`));
      const vals = [
        ...AMOUNT_COLS.slice(0, 6).map(c => yen(r, c, where)),
        yen(r, '旧DB:翌年度へ繰越し', where),
        reqKey ? yen(summaryOf.get(reqKey)?.get(y), AMOUNT_COLS[6], where) : null,
      ];
      const m = amounts.get(series) ?? amounts.set(series, new Map()).get(series)!;
      if (m.has(y)) throw new Error(`昔の DB の同じ系列・年度の額が 2 つある: ${series} ${y}`);
      m.set(y, { vals, edition, number: ov['旧事業番号'] ?? '', ministry: ov['府省庁'] ?? '', name: ov['事業名'] ?? '' });
    }
  }
  // 昔の DB にだけある事業。ID は「旧{最後の版}-{府省庁}-{旧事業番号}」。同じ版・府省庁で旧事業番号が重なるもの（2017 年度版の「新30-45」など）は、後ろに「#シート行」を付ける
  const oldOnly: GkAdded['oldOnly'] = new Map();
  const baseIds = new Map<string, number>();
  const lastOf = (series: string): [string, Rec] => { const m = lineage.members.get(series)!; const k = m[m.length - 1]!; return [k, overviewOf.get(k)!]; };
  const baseId = (k: string, ov: Rec): string => `旧${k.split('|')[0]}-${ov['府省庁'] ?? ''}-${ov['旧事業番号'] ?? ''}`;
  for (const series of amounts.keys()) if (!series.startsWith('RS:')) { const [k, ov] = lastOf(series); const b = baseId(k, ov); baseIds.set(b, (baseIds.get(b) ?? 0) + 1); }
  for (const series of amounts.keys()) {
    if (series.startsWith('RS:')) continue;
    const [k, ov] = lastOf(series);
    const b = baseId(k, ov);
    oldOnly.set(series, {
      id: baseIds.get(b)! > 1 ? `${b}#${k.split('|')[1]}` : b,
      name: ov['事業名'] ?? '', ministry: ov['府省庁'] ?? '', bureau: ov['局・庁'] ?? '', major: (ov['主要経費'] ?? '') === '' ? [] : [ov['主要経費']!],
    });
  }
  return { oldOnly, amounts, lineage };
}

/**
 * @param gk 昔の行政事業レビューの版（2014〜2023 年度版。無ければ RS だけ）。2014〜2020 年度を、確かなつなぎで結べた事業に足す（`gyoukaku-lineage.ts`）。RS につながらない事業は、昔の DB にだけある事業として足す
 */
export function buildRsJigyo(sources: readonly RsSource[], gk: readonly GkSource[] = [], book?: GkBook): RsJigyoData & { lineage?: GkLineage; oldLink?: { rows: (GkMokuLinkRow & { jigyo: number })[]; stats: GkMokuLinkStats } } {
  // 事業: 新しい版の値を使う
  const byId = new Map<string, JigyoInfo>();
  for (const s of sources) for (const [id, e] of jigyoOf(s.overview)) byId.set(id, e);
  const added = gk.length > 0 ? gyoukakuAdded(gk, sources.map(s => s.summary)) : null;
  for (const e of added?.oldOnly.values() ?? []) {
    if (byId.has(e.id)) throw new Error(`昔の DB の事業の ID が重なる: ${e.id}`);
    byId.set(e.id, e);
  }
  const ids = [...byId.keys()].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const idx = new Map(ids.map((id, i) => [id, i]));
  const jigyo = ids.map(id => { const e = byId.get(id)!; return [id, e.name, e.ministry, e.bureau, e.major.join('|')] as [string, string, string, string, string]; });

  // 額: 事業・年度ごとに新しい版の値を使う
  const vals = new Map<string, (number | null)[]>();
  for (const s of sources) for (const [k, v] of amountsOf(s.summary)) vals.set(k, v);
  const amounts: RsAmountRow[] = [];
  for (const [k, v] of vals) {
    const [id, y] = k.split('|') as [string, string];
    const i = idx.get(id);
    if (i === undefined) throw new Error(`2-1 の事業が 1-2 に無い: ${id}`);
    // 翌年度への繰越し: 翌年度の行の前年度から繰越し（翌年度の行が無い、または空欄なら null）
    const carryOut = vals.get(`${id}|${Number(y) + 1}`)?.[CARRY_IN] ?? null;
    amounts.push([i, Number(y), v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, carryOut, v[6]!] as RsAmountRow);
  }
  // 昔の年度（2014〜2020）
  const refs: RsGyoukakuRef[] = [];
  for (const [series, m] of added?.amounts ?? []) {
    const id = series.startsWith('RS:') ? series.slice(3) : added!.oldOnly.get(series)!.id;
    const i = idx.get(id);
    if (i === undefined) throw new Error(`昔の DB の系列の事業が無い: ${series}`);
    for (const [y, a] of m) {
      const v = a.vals;
      amounts.push([i, y, v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!] as RsAmountRow);
      refs.push([i, y, a.edition, a.number, a.ministry === jigyo[i]![2] ? '' : a.ministry, a.name === jigyo[i]![1] ? '' : a.name]);
    }
  }
  amounts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  refs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const years = [...new Set(amounts.map(a => a[1]))].sort((a, b) => a - b);

  // 項へのつなぎ: 事業・年度ごとに、2-2 の行がある最も新しい版の行
  const newest = new Map<string, number>();
  sources.forEach((s, n) => { for (const l of s.links) newest.set(`${l.id}|${l.year}`, n); });
  const kous: string[] = [];
  const kouIdx = new Map<string, number>();
  const entries: RsLinkEntry[] = [];
  sources.forEach((s, n) => {
    for (const l of s.links) {
      if (l.status !== 'linked' || newest.get(`${l.id}|${l.year}`) !== n) continue;
      const i = idx.get(l.id);
      if (i === undefined) throw new Error(`2-2 の事業が 1-2 に無い: ${l.id}`);
      let k = kouIdx.get(l.kouId);
      if (k === undefined) { k = kous.length; kous.push(l.kouId); kouIdx.set(l.kouId, k); }
      entries.push([i, l.year, k, l.moku, l.kind, l.yen, '']);
    }
  });
  // 昔の年度の項へのつなぎ: 系列の中の、版 Y の行の予算内訳（2-2。予算年度 Y の当初予算）を、目名で予算書の項に結ぶ
  const oldLink = added && book ? (() => {
    const { lineage } = added;
    const rsKou = new Map<string, Set<string>>();
    for (const s of sources) for (const l of s.links) if (l.kou !== '') (rsKou.get(l.id) ?? rsKou.set(l.id, new Set()).get(l.id)!).add(nameKey(l.kou));
    const index = gkBookIndex(book);
    const rowsOf = new Map<string, GkMokuLinkRow[]>();
    for (const g of gk) {
      if (!g.budget || !([...GK_YEARS, ...GK_RS_GAP_YEARS] as readonly number[]).includes(g.edition)) continue;
      const linkRows = buildGkMokuLink(g.edition, g.budget, g.overview, index, sheetRow => {
        const series = lineage.seriesOf.get(`${g.edition}|${sheetRow}`) ?? '';
        return series.startsWith('RS:') ? rsKou.get(series.slice(3)) ?? new Set() : new Set();
      });
      for (const r of linkRows) {
        if (r.year !== g.edition) throw new Error(`昔の DB の 2-2 の予算年度が版の年度でない: ${g.edition} ${r.sheetRow} ${r.year}`);
        const k = `${g.edition}|${r.sheetRow}`;
        (rowsOf.get(k) ?? rowsOf.set(k, []).get(k)!).push(r);
      }
    }
    // 使った行（系列の年度の額がある事業・年度の、その年度の版の行）。`jigyo` は事業の添字
    const used: (GkMokuLinkRow & { jigyo: number })[] = [];
    const stats: GkMokuLinkStats = { rows: {}, jigyo: {}, rsYears: {} };
    // 行を項のつなぎにする（使った行と数も残す）。結べた行があれば true
    const addRows = (i: number, y: number, rows: readonly GkMokuLinkRow[]): boolean => {
      let any = false;
      for (const r of rows) {
        used.push({ ...r, jigyo: i });
        const st = ((stats.rows[y] ??= {})[r.status] ??= [0, 0]);
        st[0]++;
        st[1] += r.yen ?? 0;
        if (r.kouId === '') continue;
        any = true;
        let k = kouIdx.get(r.kouId);
        if (k === undefined) { k = kous.length; kous.push(r.kouId); kouIdx.set(r.kouId, k); }
        entries.push([i, y, k, r.moku, r.kind, r.yen, r.status as RsOldLinkBasis]);
      }
      return any;
    };
    for (const [series, m] of added.amounts) {
      const id = series.startsWith('RS:') ? series.slice(3) : added.oldOnly.get(series)!.id;
      const i = idx.get(id)!;
      for (const y of m.keys()) {
        const j = (stats.jigyo[y] ??= { total: 0, withRows: 0, linked: 0, noReport: 0 });
        j.total++;
        const member = (lineage.members.get(series) ?? []).find(k => k.startsWith(`${y}|`));
        if (!member) { j.noReport++; continue; }
        const rows = rowsOf.get(member) ?? [];
        if (rows.length > 0) j.withRows++;
        if (addRows(i, y, rows)) j.linked++;
      }
    }
    // RS の 2021〜2023 年度: RS の 2-2 で項に結べる行が無い事業・年度だけ、系列の昔の DB の版の予算内訳で結ぶ（RS の行と昔の DB の行を、同じ事業・年度で混ぜない）
    const rsLinked = new Set(entries.filter(e => e[6] === '').map(e => `${e[0]}|${e[1]}`));
    for (const y of GK_RS_GAP_YEARS) {
      const st = (stats.rsYears[y] ??= { total: 0, rsLinked: 0, withReport: 0, linked: 0 });
      for (const k of vals.keys()) {
        const [id, yy] = k.split('|') as [string, string];
        if (Number(yy) !== y) continue;
        const i = idx.get(id)!;
        st.total++;
        if (rsLinked.has(`${i}|${y}`)) { st.rsLinked++; continue; }
        const member = (lineage.members.get(`RS:${id}`) ?? []).find(m => m.startsWith(`${y}|`));
        if (!member) continue;
        st.withReport++;
        if (addRows(i, y, rowsOf.get(member) ?? [])) st.linked++;
      }
    }
    return { rows: used, stats };
  })() : undefined;
  const oldYears = [...new Set(refs.map(r => r[1]))].sort((a, b) => a - b);
  const oldOnly = [...(added?.oldOnly.values() ?? [])].map(e => idx.get(e.id)!).sort((a, b) => a - b);
  // 特別会計の「経理」の行（昔の DB にだけある事業で、事業名が「経理」で終わるもの）。会計全体の歳出を 1 行に書いたもの（`RS_ACCOUNT_NOTE`）
  const accounts = oldOnly.filter(i => /経理$/u.test(jigyo[i]![1]));
  return { years, kous, jigyo, amounts, links: entries, oldYears, oldOnly, oldRefs: refs, accounts, ...(added ? { lineage: added.lineage } : {}), ...(oldLink ? { oldLink } : {}) };
}
