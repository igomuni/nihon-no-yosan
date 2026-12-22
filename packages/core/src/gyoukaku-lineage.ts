/**
 * 昔の行政事業レビュー（行革事務局の主要事項のデータベース、2014〜2023 年度版。`gyoukaku-v0`）の事業を、版をまたいでつなぎ、RS の予算事業 ID に結ぶ。純粋な関数。仕様: docs/guides/rs-tab.md（「昔の年度」）
 *
 * つなぎは 2 段:
 * 1. 版 e の事業 → 版 e−1 の事業: シートの「関連する過去のレビューシートの事業番号」（前年度の欄）で前の版の行を探し、事業名か当初予算（両方の版にある年度）も合うものを確かなつなぎとする。
 *    番号が無い・合わないときは、同じ府省の前の版の中で、当初予算が 2 年以上すべて合う行が 1 つ、または事業名が同じ行が 1 つのものを探す（事業名だけは推測）。
 *    後ろの版につながらない前の版の行は、別の府省の行（所管が移った事業）と、当初予算が 2 年以上合い、事業名が合うか 1,000 億円以上のときだけ結ぶ。
 * 2. 2023 年度版の事業 → RS の予算事業 ID: RS の 2021〜2023 年度は行革事務局の DB から移した値なので、府省（RS は政策所管府省庁）＋当初予算＋事業名で照らし合わせる。
 *    2021〜2023 年度の当初予算が無い事業（補正予算だけの事業など）は、事業名が同じ 1 件と、当初予算のほかの額（補正予算・繰越し・予備費等・歳出予算現額・執行額）で確かめる。
 * 金額は、百万円の丸めの差（1 百万円未満）を同じとみなす。
 *
 * 系列（同じ事業として年度の線をつなぐ範囲）は、確かなつなぎだけで、前後が 1 対 1 のときだけ延ばす（統合・分割で切る）。
 */

/** 昔の版の 1 事業（1-2 の行と、2-1 の当初予算） */
export interface GkLineageRow {
  /** 版の年度 */
  edition: number;
  /** 事業シートの行（版の中で一意） */
  sheetRow: number;
  /** 府省庁（1-2 の `府省庁`） */
  ministry: string;
  name: string;
  /** 1-2 の `旧事業番号`（部分を `-` でつないだもの） */
  number: string;
  /** 1-2 の `旧DB:関連する過去の事業番号(前年度)`（1 つのセルに書く様式） */
  prevText: string;
  /** 1-2 の `旧DB:関連する過去の事業番号(前年度・欄)`（欄ごとに「所管府省名|番号1|番号2|番号3」、改行区切り） */
  prevParts: string;
  /** 予算年度 → 当初予算（円。2-1 に行が無い年度は持たない。行はあるが空なら null） */
  initial: ReadonlyMap<number, number | null>;
  /** 予算年度 → 当初予算のほかの額（円。`OTHER_AMOUNT_COLS` の順。空は null） */
  others: ReadonlyMap<number, readonly (number | null)[]>;
}

/** RS の事業（2-1 から） */
export interface GkRsInfo {
  id: string;
  /** 政策所管府省庁（空なら府省庁） */
  ministry: string;
  name: string;
  /** 予算年度（2021〜2023）→ 当初予算（版ごとに値が違えば複数） */
  initial: ReadonlyMap<number, ReadonlySet<number>>;
  /** 予算年度（2021〜2023）→ 当初予算のほかの額（`OTHER_AMOUNT_COLS` の順。版ごとに値が違えば複数） */
  others: ReadonlyMap<number, readonly ReadonlySet<number>[]>;
}

/** 2-1 の、当初予算のほかの額の列（RS へのつなぎで、当初予算の無い事業を確かめるのに使う） */
const OTHER_AMOUNT_COLS = [
  '補正予算(一般会計・特別会計合計)', '前年度から繰越し(一般会計・特別会計合計)', '予備費等(一般会計・特別会計合計)',
  '計(一般会計・特別会計歳出予算現額合計)', '執行額(一般会計・特別会計合計)',
] as const;

/** つなぎの強さ: certain = 確か、guess = 事業名だけ（推測）、related = 番号だけ（名前も金額も違う。前身・関連の事業の可能性） */
export type GkLinkStrength = 'certain' | 'guess' | 'related';

export interface GkOldLink {
  edition: number;
  sheetRow: number;
  prevSheetRow: number;
  method: string;
  strength: GkLinkStrength;
}

export interface GkRsLink {
  sheetRow: number;
  /** つないだ予算事業 ID。つながらなければ null */
  rsId: string | null;
  method: string;
  strength: GkLinkStrength | null;
}

export interface GkLineage {
  oldLinks: GkOldLink[];
  rsLinks: GkRsLink[];
  /** `${版}|${シート行}` → 系列の鍵（RS につながる系列は `RS:${予算事業 ID}`、ほかは `GK:${最後の版}|${シート行}`） */
  seriesOf: Map<string, string>;
  /** 系列ごとの、版の古い順の行の鍵 */
  members: Map<string, string[]>;
  stats: {
    /** 版ごと、つなぎ方ごとの、前の版につないだ行の数（つながらない行は「つながらない」） */
    oldLinks: Record<number, Record<string, number>>;
    /** 2023 年度版の行の、RS へのつなぎ方ごとの数 */
    rsLinks: Record<string, number>;
    /** RS につながった系列の、たどり着いた一番古い版ごとの数 */
    rsSeriesReach: Record<number, number>;
  };
}

const NEW_MARK = new Set(['-', '－', '―', 'ー', '新規', 'なし', '無し', '該当なし', '―――', '--']);
/** 昔の DB と RS で名前の違う府省 */
const OLD_TO_RS_MINISTRY: Record<string, string> = { 中小企業庁: '経済産業省', 特定個人情報保護委員会: '個人情報保護委員会' };

const nk = (s: string | undefined): string => (s ?? '').normalize('NFKC').trim();
export const gkNameKey = (s: string): string => nk(s).replace(/[\s\u3000]/gu, '');
const zeroBlank = (s: string): string => (s === '0' || s === '' ? '' : s);
const approx = (x: number, z: number): boolean => Math.abs(x - z) < 1_000_000;
const keyOf = (edition: number, sheetRow: number): string => `${edition}|${sheetRow}`;
/** 府省をまたぐつなぎで、事業名が合わなくても金額だけで結ぶ下限（円）。これより小さい額は、府省の違う別の事業と偶然合うことが多い（`linkGkEditions`） */
const CROSS_MINISTRY_MIN_YEN = 100_000_000_000;

/** 事業の番号の鍵: [府省庁, 番号1, 番号2, 番号3]。版で書き方が違う（2014 は 1 つ、2015〜2020 は「新NN-」の付くものがある、2021 からは「版-府省略称-」が前に付く） */
type NumKey = [string, string, string, string];
export function gkOwnKey(r: Pick<GkLineageRow, 'edition' | 'ministry' | 'number'>): NumKey {
  const m = nk(r.ministry);
  const n = nk(r.number);
  if (r.edition === 2014) return [m, '', n, ''];
  const t = n.split('-');
  const rest = r.edition >= 2021 ? t.slice(2) : t;
  if ((rest[0] ?? '').startsWith('新')) return [m, rest[0] ?? '', rest[1] ?? '', zeroBlank(rest[2] ?? '')];
  if (r.edition >= 2021) return [m, rest[0] ?? '', rest[1] ?? '', zeroBlank(rest[2] ?? '')];
  return [m, '', rest[0] ?? '', zeroBlank(rest[1] ?? '')];
}
const numKeyStr = (k: NumKey): string => k.join('|');

/** 府省の略称（2021 年度版からの番号の 2 つ目）→ 府省庁 */
function shortMinistries(rows: readonly GkLineageRow[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (r.edition < 2021) continue;
    const s = nk(r.number).split('-')[1] ?? '';
    const c = counts.get(s) ?? counts.set(s, new Map()).get(s)!;
    c.set(nk(r.ministry), (c.get(nk(r.ministry)) ?? 0) + 1);
  }
  const out = new Map<string, string>();
  for (const [s, c] of counts) out.set(s, [...c].sort((a, b) => b[1] - a[1])[0]![0]);
  return out;
}

/** 前年度の欄から、前の版の番号の鍵を読む（読めない書き方は読まない） */
export function gkPrevKeys(r: Pick<GkLineageRow, 'ministry' | 'prevText' | 'prevParts'>, shortToFull: ReadonlyMap<string, string>): { keys: NumKey[]; saidNew: boolean } {
  const cur = nk(r.ministry);
  const resolve = (name: string): string => { const n = nk(name); return n === '' ? cur : shortToFull.get(n) ?? n; };
  const keys: NumKey[] = [];
  const raws: string[] = [];
  const text = nk(r.prevText);
  if (text !== '') {
    raws.push(text);
    if (!NEW_MARK.has(text)) {
      for (const p0 of text.split(/[、,・/\n]|及び/u)) {
        let piece = p0.trim();
        if (piece === '') continue;
        let m = cur;
        const mm = /^(.*?)[(（]\s*([^)）]*)[)）]$/u.exec(piece);
        if (mm && !/^[\d新-]+$/u.test(mm[1] || 'x')) { m = resolve(mm[1] ?? ''); piece = mm[2] ?? ''; }
        piece = piece.replace(/[－ー]/gu, '-');
        const m2 = /^(新\d+)-?(\d+)(?:-(\d+))?$/u.exec(piece);
        if (m2) { keys.push([m, m2[1]!, String(Number(m2[2])), zeroBlank(m2[3] ?? '')]); continue; }
        const m3 = /^(\d+)(?:-(\d+))?$/u.exec(piece);
        if (m3) keys.push([m, '', String(Number(m3[1])), zeroBlank(m3[2] ?? '')]);
      }
    }
  }
  for (const line of r.prevParts.split('\n')) {
    if (line === '') continue;
    const [mn = '', a0 = '', b0 = '', c0 = ''] = line.split('|');
    raws.push([nk(mn), nk(a0), nk(b0), zeroBlank(nk(c0))].join('/'));
    const a = NEW_MARK.has(nk(a0)) ? '' : nk(a0);
    let b = nk(b0);
    if (b === '' || NEW_MARK.has(b)) continue;
    b = b.replace(/^0+(?=\d)/u, '');
    keys.push([resolve(mn), a, b, zeroBlank(nk(c0))]);
  }
  const saidNew = keys.length === 0 && raws.every(x => NEW_MARK.has(x) || x === '' || x.startsWith('/'));
  return { keys, saidNew };
}

/**
 * 前年度の欄の、2 つ以上の番号がくっついた数（2015〜2017 年度版の 28 セル。`2780280` = 278 と 280、`1300132` = 130 と 132、`553613620` = 553・613・620 など）を分ける。
 * 元の Excel では、4 桁に 0 を詰めた番号か、3 桁の番号を、区切りなしにつないだ形になっている（数のセルなので頭の 0 は落ちている）。
 * 1〜4 桁ずつに切り、どの切れ端も前の版の同じ府省に番号のある分け方のうち、切れ端の数が最も少ないものが 1 つだけのときだけ、その分け方を使う（2 つ以上なら分けない）。
 * 前の版に元の数そのものの番号があれば分けない（呼ぶ側で、番号が見つからないときだけ呼ぶ）。分けた番号も、ほかの番号と同じく、名前か金額で確かめる（`linkGkEditions`）。
 * @param digits くっついた数（6 桁以上の数字だけ）
 * @param exists 前の版の、同じ府省に、その番号（頭の 0 を落とした形）の行があるか
 */
export function gkSplitMergedNumber(digits: string, exists: (n: string) => boolean): string[] | null {
  if (!/^\d{6,}$/u.test(digits)) return null;
  // best[i] = digits[i..] の最少の切れ端の数と、その分け方（2 つ以上あれば null）
  const best: ({ n: number; parts: string[] | null } | undefined)[] = new Array(digits.length + 1);
  best[digits.length] = { n: 0, parts: [] };
  for (let i = digits.length - 1; i >= 0; i--) {
    let cur: { n: number; parts: string[] | null } | undefined;
    for (let len = 1; len <= 4 && i + len <= digits.length; len++) {
      const piece = digits.slice(i, i + len);
      const num = piece.replace(/^0+/u, '');
      if (num === '' || !exists(num)) continue;
      const rest = best[i + len];
      if (!rest) continue;
      const n = rest.n + 1;
      const parts = rest.parts === null ? null : [num, ...rest.parts];
      if (!cur || n < cur.n) cur = { n, parts };
      else if (n === cur.n) cur = { n, parts: null };
    }
    best[i] = cur;
  }
  const r = best[0];
  return r && r.n >= 2 && r.parts ? r.parts : null;
}

/** 当初予算の一致: 両方の行にある年度で比べ、[一致した年数, 比べた年数]（両方 0 か空の年度は数えない） */
function amountAgree(a: GkLineageRow, b: GkLineageRow): [number, number] {
  let eq = 0, cmp = 0;
  for (const [y, x] of a.initial) {
    if (!b.initial.has(y)) continue;
    const z = b.initial.get(y) ?? null;
    if (!x && !z) continue;
    cmp++;
    if (x && z && approx(x, z)) eq++;
  }
  return [eq, cmp];
}

const oldStrength = (method: string): GkLinkStrength => (method.startsWith('明示（') || method.startsWith('金額一致') ? 'certain' : method.startsWith('名前一致') ? 'guess' : 'related');
/** 当初予算が無い事業の、事業名と、当初予算のほかの額でのつなぎ方の名前 */
const OTHER_AMOUNTS_MATCH = '補正・執行額などの一致+名前一致（当初予算なし）';
const rsStrength = (method: string): GkLinkStrength | null => (method === '金額一致+名前一致' || method === '金額一部一致+名前一致' || method.startsWith('金額一致（名前違い）') || method === OTHER_AMOUNTS_MATCH ? 'certain' : method.startsWith('名前一致のみ') ? 'guess' : null);

/** 版 e の行を、版 e−1 の行につなぐ */
export function linkGkEditions(rows: readonly GkLineageRow[]): { links: GkOldLink[]; stats: Record<number, Record<string, number>> } {
  const shortToFull = shortMinistries(rows);
  const byEd = new Map<number, GkLineageRow[]>();
  for (const r of rows) (byEd.get(r.edition) ?? byEd.set(r.edition, []).get(r.edition)!).push(r);
  for (const list of byEd.values()) list.sort((a, b) => a.sheetRow - b.sheetRow);
  const exact = new Map<number, Map<string, GkLineageRow[]>>();
  const loose = new Map<number, Map<string, GkLineageRow[]>>();
  const byMinistry = new Map<number, Map<string, GkLineageRow[]>>();
  const push = <T>(m: Map<string, T[]>, k: string, v: T): void => { (m.get(k) ?? m.set(k, []).get(k)!).push(v); };
  for (const [ed, list] of byEd) {
    const e = new Map<string, GkLineageRow[]>(), l = new Map<string, GkLineageRow[]>(), bm = new Map<string, GkLineageRow[]>();
    for (const r of list) {
      const k = gkOwnKey(r);
      push(e, numKeyStr(k), r);
      push(l, numKeyStr([k[0], k[1], k[2], '']), r);
      push(bm, nk(r.ministry), r);
    }
    exact.set(ed, e); loose.set(ed, l); byMinistry.set(ed, bm);
  }
  const sameName = (a: GkLineageRow, b: GkLineageRow): boolean => gkNameKey(a.name) === gkNameKey(b.name);
  const search = (r: GkLineageRow, ped: number): [GkLineageRow[], string | null] => {
    const pool = byMinistry.get(ped)?.get(nk(r.ministry)) ?? [];
    const cands = pool.filter(p => { const [eq, cmp] = amountAgree(r, p); return cmp >= 2 && eq === cmp; });
    if (cands.length === 1) return [cands, sameName(r, cands[0]!) ? '金額一致+名前一致' : '金額一致'];
    if (cands.length > 1) {
      const c2 = cands.filter(p => sameName(r, p));
      if (c2.length === 1) return [c2, '金額一致+名前一致'];
    }
    const c3 = pool.filter(p => sameName(r, p));
    if (c3.length === 1) return [c3, '名前一致のみ（推測）'];
    return [[], null];
  };
  const links: GkOldLink[] = [];
  const stats: Record<number, Record<string, number>> = {};
  const count = (ed: number, k: string): void => { const s = stats[ed] ?? (stats[ed] = {}); s[k] = (s[k] ?? 0) + 1; };
  for (const ed of [...byEd.keys()].sort((a, b) => a - b)) {
    const ped = ed - 1;
    if (!byEd.has(ped)) continue;
    for (const r of byEd.get(ed)!) {
      const { keys, saidNew } = gkPrevKeys(r, shortToFull);
      const found = new Map<number, GkLineageRow>();
      let split = false;
      for (const k of keys) {
        let hit = exact.get(ped)?.get(numKeyStr(k));
        if (!hit && k[3] === '') hit = loose.get(ped)?.get(numKeyStr(k));
        // 番号が見つからず、くっついた数に見えるとき: 前の版の番号で分ける（`gkSplitMergedNumber`）
        if (!hit && k[1] === '' && k[3] === '') {
          const parts = gkSplitMergedNumber(k[2], n => loose.get(ped)?.has(numKeyStr([k[0], '', n, ''])) ?? false);
          if (parts) {
            split = true;
            hit = parts.flatMap(n => loose.get(ped)?.get(numKeyStr([k[0], '', n, ''])) ?? []);
          }
        }
        for (const h of hit ?? []) found.set(h.sheetRow, h);
      }
      const foundRows = [...found.values()].sort((a, b) => a.sheetRow - b.sheetRow);
      const strong = foundRows.filter(p => { const [eq, cmp] = amountAgree(r, p); return sameName(r, p) || (cmp > 0 && eq === cmp) || eq >= 1; });
      let chosen: GkLineageRow[];
      let method: string | null;
      if (strong.length > 0) { chosen = strong; method = '明示（名前か金額も合う）'; }
      else {
        [chosen, method] = search(r, ped);
        if (chosen.length > 0 && foundRows.length > 0) method += '（明示の番号とは別の行）';
        else if (chosen.length === 0 && foundRows.length > 0) { chosen = foundRows; method = '明示のみ（名前も金額も違う。前身・関連の事業の可能性）'; }
      }
      if (chosen.length === 0 || method === null) { count(ed, saidNew ? 'つながらない（新規と記載）' : 'つながらない'); continue; }
      if (split && chosen.some(p => found.has(p.sheetRow))) method += '［くっついた番号を分けて読んだ］';
      for (const p of chosen) links.push({ edition: ed, sheetRow: r.sheetRow, prevSheetRow: p.sheetRow, method, strength: oldStrength(method) });
      count(ed, method);
    }
    // 府省をまたぐつなぎ（所管が移った事業）: 前の版で、後ろの版のどの行にもつながらない行を、別の府省の行と結ぶ。
    // 両方に値のある年度の当初予算が 2 年以上あってすべて合い、互いにほかの候補が無く、さらに事業名が合う（括弧書きを除いて同じか、一方が他方を含む）か、合った額がどれも 1,000 億円以上のときだけ（小さい額は偶然の一致が多い）
    const linkedPrev = new Set(links.filter(l => l.edition === ed).map(l => l.prevSheetRow));
    const orphans = (byEd.get(ped) ?? []).filter(p => !linkedPrev.has(p.sheetRow));
    const both = (a: GkLineageRow, b: GkLineageRow): number[] | null => {
      const ys: number[] = [];
      for (const [y, x] of a.initial) {
        const z = b.initial.get(y) ?? null;
        if (!x || !z) continue;
        if (!approx(x, z)) return null;
        ys.push(x);
      }
      return ys.length >= 2 ? ys : null;
    };
    const bare = (n: string): string => gkNameKey(n).replace(/[(（][^)）]*[)）]/gu, '');
    const nameLike = (a: GkLineageRow, b: GkLineageRow): boolean => { const x = bare(a.name), y = bare(b.name); return x !== '' && y !== '' && (x.includes(y) || y.includes(x)); };
    const crossOk = (r: GkLineageRow, p: GkLineageRow): boolean => {
      if (nk(r.ministry) === nk(p.ministry)) return false;
      const ys = both(r, p);
      return ys !== null && (nameLike(r, p) || ys.every(v => v >= CROSS_MINISTRY_MIN_YEN));
    };
    for (const p of orphans) {
      const cands = byEd.get(ed)!.filter(r => crossOk(r, p));
      if (cands.length !== 1) continue;
      const r = cands[0]!;
      if (orphans.some(q => q !== p && crossOk(r, q))) continue;
      const method = nameLike(r, p) ? '金額一致+名前一致（府省をまたぐ）' : '金額一致（府省をまたぐ。1,000 億円以上）';
      links.push({ edition: ed, sheetRow: r.sheetRow, prevSheetRow: p.sheetRow, method, strength: 'certain' });
      count(ed, method);
    }
  }
  return { links, stats };
}

/** 当初予算のほかの額が、両方に 0 でない値のある年度・列で 1 つ以上あり、すべて合うか（執行額など、後から入る値は片方が空のことがあるので、片方だけの値は比べない） */
function otherAmountsAgree(r: GkLineageRow, x: GkRsInfo): boolean {
  let compared = 0;
  for (const y of [2021, 2022, 2023]) {
    const b = x.others.get(y);
    for (const [i, v] of (r.others.get(y) ?? []).entries()) {
      const ws = [...(b?.[i] ?? [])].filter(w => w !== 0);
      if (!v || ws.length === 0) continue;
      if (!ws.some(w => approx(v, w))) return false;
      compared++;
    }
  }
  return compared > 0;
}

/** 2023 年度版の行を、RS の予算事業 ID に結ぶ */
export function linkGkToRs(rows2023: readonly GkLineageRow[], rs: readonly GkRsInfo[]): GkRsLink[] {
  const byMinistry = new Map<string, GkRsInfo[]>();
  for (const x of rs) { const m = nk(x.ministry); (byMinistry.get(m) ?? byMinistry.set(m, []).get(m)!).push(x); }
  return [...rows2023].sort((a, b) => a.sheetRow - b.sheetRow).map(r => {
    const m0 = nk(r.ministry);
    const pool = byMinistry.get(OLD_TO_RS_MINISTRY[m0] ?? m0) ?? [];
    const oy = new Map<number, number>();
    for (const y of [2021, 2022, 2023]) { const v = r.initial.get(y); if (v) oy.set(y, v); }
    const ycount = oy.size;
    const votes = new Map<string, number>();
    if (ycount > 0) {
      for (const x of pool) {
        let n = 0;
        for (const [y, v] of oy) if ([...(x.initial.get(y) ?? [])].some(w => w && approx(w, v))) n++;
        if (n > 0) votes.set(x.id, n);
      }
    }
    const nm = gkNameKey(r.name);
    const nameHits = pool.filter(x => gkNameKey(x.name) === nm).map(x => x.id);
    const out = (rsId: string | null, method: string): GkRsLink => ({ sheetRow: r.sheetRow, rsId, method, strength: rsId === null ? null : rsStrength(method) });
    if (votes.size > 0) {
      const best = Math.max(...votes.values());
      const top = [...votes].filter(([, c]) => c === best).map(([id]) => id);
      const full = best === ycount;
      if (top.length > 1) {
        const t2 = top.filter(id => nameHits.includes(id));
        if (t2.length === 1) return out(t2[0]!, full ? '金額一致+名前一致' : '金額一部一致+名前一致');
        if (nameHits.length === 1 && !top.includes(nameHits[0]!)) return out(nameHits[0]!, '名前一致のみ（推測）');
        return out(null, '金額一致が複数');
      }
      const id = top[0]!;
      if (full && ycount >= 2) return out(id, nameHits.includes(id) ? '金額一致+名前一致' : '金額一致（名前違い）');
      if (nameHits.includes(id)) return out(id, full ? '金額一致+名前一致' : '金額一部一致+名前一致');
      if (nameHits.length === 1) return out(nameHits[0]!, '名前一致のみ（推測）');
      return out(null, full ? '金額一致1年のみ（名前違い）' : '金額一部一致のみ（名前違い）');
    }
    if (nameHits.length === 1) {
      const x = pool.find(p => p.id === nameHits[0])!;
      return out(x.id, ycount === 0 && otherAmountsAgree(r, x) ? OTHER_AMOUNTS_MATCH : '名前一致のみ（推測）');
    }
    if (nameHits.length > 1) return out(null, '名前一致が複数');
    return out(null, ycount === 0 ? '手がかりなし（2021〜2023 年度の当初予算なし）' : '手がかりなし');
  });
}

/** 版をまたぐつなぎと RS へのつなぎから、系列を作る（確かなつなぎだけ、1 対 1 のときだけ延ばす） */
export function gkLineage(rows: readonly GkLineageRow[], rs: readonly GkRsInfo[]): GkLineage {
  const { links: oldLinks, stats: oldStats } = linkGkEditions(rows);
  const last = Math.max(...rows.map(r => r.edition));
  const rsLinks = last === 2023 ? linkGkToRs(rows.filter(r => r.edition === 2023), rs) : [];
  const prevOf = new Map<string, GkOldLink[]>();
  const nextOf = new Map<string, GkOldLink[]>();
  for (const l of oldLinks) {
    const a = keyOf(l.edition, l.sheetRow), b = keyOf(l.edition - 1, l.prevSheetRow);
    (prevOf.get(a) ?? prevOf.set(a, []).get(a)!).push(l);
    (nextOf.get(b) ?? nextOf.set(b, []).get(b)!).push(l);
  }
  /** 後ろの版へ延ばせるつなぎ: 確かで、後ろの行の前が 1 つ、前の行の後ろが 1 つ */
  const forward = (k: string): string | null => {
    const n = nextOf.get(k) ?? [];
    if (n.length !== 1) return null;
    const l = n[0]!;
    const a = keyOf(l.edition, l.sheetRow);
    return l.strength === 'certain' && (prevOf.get(a) ?? []).length === 1 ? a : null;
  };
  const claims = new Map<string, number>();
  for (const l of rsLinks) if (l.rsId !== null) claims.set(l.rsId, (claims.get(l.rsId) ?? 0) + 1);
  const rsOf = new Map(rsLinks.map(l => [keyOf(2023, l.sheetRow), l]));
  const seriesOf = new Map<string, string>();
  const ends = new Map<string, string>();
  const endOf = (k: string): string => {
    const known = ends.get(k);
    if (known) return known;
    const n = forward(k);
    const e = n === null ? k : endOf(n);
    ends.set(k, e);
    return e;
  };
  const sorted = [...rows].sort((a, b) => a.edition - b.edition || a.sheetRow - b.sheetRow);
  // 後ろから決める（再帰を浅くする）
  for (const r of [...sorted].reverse()) endOf(keyOf(r.edition, r.sheetRow));
  const members = new Map<string, string[]>();
  for (const r of sorted) {
    const k = keyOf(r.edition, r.sheetRow);
    const e = endOf(k);
    const rl = rsOf.get(e);
    const s = rl && rl.rsId !== null && rl.strength === 'certain' && claims.get(rl.rsId) === 1 ? `RS:${rl.rsId}` : `GK:${e}`;
    seriesOf.set(k, s);
    (members.get(s) ?? members.set(s, []).get(s)!).push(k);
  }
  const rsStats: Record<string, number> = {};
  for (const l of rsLinks) rsStats[l.method] = (rsStats[l.method] ?? 0) + 1;
  const reach: Record<number, number> = {};
  for (const [s, ks] of members) if (s.startsWith('RS:')) { const ed = Number(ks[0]!.split('|')[0]); reach[ed] = (reach[ed] ?? 0) + 1; }
  return { oldLinks, rsLinks, seriesOf, members, stats: { oldLinks: oldStats, rsLinks: rsStats, rsSeriesReach: reach } };
}

/** 円の額の文字（空は null）。整数でなければ止まる */
const yenOrNull = (s: string | undefined, where: string): number | null => {
  const t = (s ?? '').trim();
  if (t === '') return null;
  if (!/^-?\d+$/u.test(t)) throw new Error(`額が整数でない: ${where} 「${s}」`);
  return Number(t);
};

/** `gyoukaku-v0` の 1 つの版の 1-2・2-1 の行から、つなぎの入力を作る（2-1 は `旧DB:シート行` で 1-2 に結ぶ） */
export function gkLineageRowsOf(edition: number, overview: readonly Record<string, string>[], summary: readonly Record<string, string>[]): GkLineageRow[] {
  const initial = new Map<number, Map<number, number | null>>();
  const others = new Map<number, Map<number, (number | null)[]>>();
  for (const r of summary) {
    const sr = Number(r['旧DB:シート行']);
    const y = Number(r['予算年度']);
    const m = initial.get(sr) ?? initial.set(sr, new Map()).get(sr)!;
    if (m.has(y)) throw new Error(`2-1 に同じ事業・年度の行が 2 つある: ${edition} ${sr} ${y}`);
    m.set(y, yenOrNull(r['当初予算(一般会計・特別会計合計)'], `${edition} ${sr} ${y}`));
    (others.get(sr) ?? others.set(sr, new Map()).get(sr)!).set(y, OTHER_AMOUNT_COLS.map(c => yenOrNull(r[c], `${edition} ${sr} ${y} ${c}`)));
  }
  return overview.map(r => {
    const sr = Number(r['旧DB:シート行']);
    if (!Number.isInteger(sr) || sr <= 0) throw new Error(`1-2 の旧DB:シート行が読めない: ${edition} ${r['旧DB:シート行']}`);
    return {
      edition, sheetRow: sr, ministry: r['府省庁'] ?? '', name: r['事業名'] ?? '', number: r['旧事業番号'] ?? '',
      prevText: r['旧DB:関連する過去の事業番号(前年度)'] ?? '', prevParts: r['旧DB:関連する過去の事業番号(前年度・欄)'] ?? '',
      initial: initial.get(sr) ?? new Map(), others: others.get(sr) ?? new Map(),
    };
  });
}

/** RS の 2-1 の行（古い版から新しい版の順）から、2021〜2023 年度の額を持つ事業の情報を作る。府省・事業名は新しい版のもの */
export function gkRsInfoOf(summaries: readonly (readonly Record<string, string>[])[]): GkRsInfo[] {
  const info = new Map<string, { ministry: string; name: string; initial: Map<number, Set<number>>; others: Map<number, Set<number>[]> }>();
  const cols = ['当初予算(一般会計・特別会計合計)', ...OTHER_AMOUNT_COLS];
  for (const summary of summaries) {
    const first = new Map<string, (number | null)[]>();
    for (const r of summary) {
      const id = r['予算事業ID'] ?? '', y = r['予算年度'] ?? '';
      if (id === '' || y === '') continue;
      const e = info.get(id) ?? info.set(id, { ministry: '', name: '', initial: new Map(), others: new Map() }).get(id)!;
      e.ministry = (r['政策所管府省庁'] ?? '') || (r['府省庁'] ?? '');
      e.name = r['事業名'] ?? '';
      const k = `${id}|${y}`;
      const vals = first.get(k) ?? first.set(k, cols.map(() => null)).get(k)!;
      cols.forEach((c, i) => {
        const t = (r[c] ?? '').replace(/[\s,]/gu, '');
        const v = t === '' ? null : Number(t);
        if (v !== null && !Number.isFinite(v)) throw new Error(`RS の額が読めない: ${id} ${y} ${c}`);
        vals[i] ??= v;
      });
    }
    for (const [k, [initial, ...others]] of first) {
      const [id, y] = k.split('|') as [string, string];
      const year = Number(y);
      if (year < 2021 || year > 2023) continue;
      const e = info.get(id)!;
      if (initial != null) (e.initial.get(year) ?? e.initial.set(year, new Set()).get(year)!).add(initial);
      const sets = e.others.get(year) ?? e.others.set(year, others.map(() => new Set<number>())).get(year)!;
      others.forEach((v, i) => { if (v !== null) sets[i]!.add(v); });
    }
  }
  return [...info].map(([id, e]) => ({ id, ...e }));
}
