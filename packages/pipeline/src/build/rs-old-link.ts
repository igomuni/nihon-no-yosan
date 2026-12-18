/**
 * 昔の行政事業レビュー（`gyoukaku-v0`）の予算内訳の行を、予算書の項に、目名でつなぐ。仕様: docs/guides/rs-link.md の「昔の年度（目名でつなぐ）」
 *
 * 昔の DB の 2-2（予算内訳）は、2022 年度版まで項の欄が無い。あるのは、1-2 の会計区分（一般会計・特別会計と勘定の名前）と、2-2 の目名・額（版の年度の当初予算）だけ。
 * そこで、同じ予算年度の予算書で、府省庁・会計が合い、同じ目名の目を持つ項を探す。項が 1 つなら結ぶ。複数なら、決められる手がかり（額・RS の項名・局・庁）が
 * 1 つに絞るときだけ結び、絞れなければ結ばない（`ambiguous`。候補を残す）。どの行も捨てずに、理由（`status`）を付けて返す。
 */
import { nameKey, type LifecycleKou, type Rec, type RsOldLinkBasis } from '@nihon-no-yosan/core';

/** 結べた手がかり（`RsOldLinkBasis`） */
export type GkMokuBasis = RsOldLinkBasis;
/**
 * 結べない: `ambiguous` = 目名の合う項が複数あり、絞れない。`kouNameAmbiguous` = 項名の合う項が複数。`sonota` = 目が「その他」。`notMoku` = 目の欄が事項の名前（「(事項)…」）。
 * `noMoku` = 目名が予算書に無い（言い換え・略称・誤字など）。`noAccount` = 会計区分から、その年度の予算書の会計が分からない。`noBook` = その年度の予算書が無い。
 */
export type GkMokuStatus = GkMokuBasis | 'ambiguous' | 'kouNameAmbiguous' | 'sonota' | 'notMoku' | 'noMoku' | 'noAccount' | 'noBook';
export const GK_MOKU_LINKED: readonly GkMokuStatus[] = ['kou', 'moku', 'mokuAmount', 'mokuRsKou', 'mokuBureau', 'kouName'];

export interface GkMokuLinkRow {
  edition: number;
  /** 昔の DB のシートの行（`旧DB:シート行`）。1-2・2-1 と同じ */
  sheetRow: string;
  year: number;
  /** 予算種別（昔の DB は、どの行も当初予算） */
  kind: string;
  /** 元の目名 */
  moku: string;
  status: GkMokuStatus;
  /** 結べた項（`LifecycleKou.id`）。結べたときだけ */
  kouId: string;
  /** 目名で探した項の候補（`ambiguous` などで、決めなかったときの確かめ用。結べたときも、絞る前の候補） */
  candidates: string[];
  /** 予算額（円）。空欄は null */
  yen: number | null;
}

/** 予算書の項と目（`npm run build:data` の項の表と目の表） */
export interface GkBook {
  kous: readonly LifecycleKou[];
  /** 予算書の目: [項の id, 目名, 政府案（千円。無ければ null）]。政府案が無い目（概算要求・補正・決算だけの目）は渡さない */
  moku: readonly (readonly [string, string, number | null])[];
}

/** 目の欄の文字を、目名の鍵にする。前に付いた「(目)」、後ろの「外N目」「(…勘定)」「(一般会計・…)」、全体を囲む括弧を外す */
export function gkMokuText(raw: string): { key: string; tag: '' | '項' | '事項'; accounts: string[] } {
  let s = nameKey(raw);
  let tag: '' | '項' | '事項' = '';
  const pre = /^\((目|項|事項|大事項|大項目)\)/u.exec(s);
  if (pre) { tag = pre[1] === '目' ? '' : pre[1] === '項' ? '項' : '事項'; s = s.slice(pre[0].length); }
  s = s.replace(/外\d+目$/u, '');
  // 後ろの括弧に会計・勘定の名前（「庁費(雇用勘定)」「諸謝金(一般会計・雇用勘定)」）。会計の絞り込みに使う
  let accounts: string[] = [];
  const acc = /\(([^()]*(?:勘定|会計))\)$/u.exec(s);
  if (acc) { accounts = acc[1]!.split(/[・、,]/u).filter(a => a !== ''); s = s.slice(0, acc.index); }
  const wrap = /^\(([^()]+)\)$/u.exec(s);
  if (wrap) s = wrap[1]!;
  return { key: s, tag, accounts };
}

const SONOTA = new Set(['その他', 'その他経費', 'その他の経費']);

const yenOf = (s: string | undefined): number | null => {
  const t = (s ?? '').replace(/[\s,]/g, '');
  const m = /^(-?\d+)(?:\.0+)?$/.exec(t);
  return m ? Number(m[1]) : null;
};

/** 予算書の、年度ごとの索引 */
interface YearBook {
  general: LifecycleKou[];
  /** 特別会計の名前（「特別会計」を付けた形。長い順） */
  specials: { name: string; key: string; kous: LifecycleKou[] }[];
  /** 項の id → 目名の鍵 → 政府案（千円）の合計（同じ目名が分類コード違いで複数あるときは足す。どれも無ければ null） */
  mokuOf: Map<string, Map<string, number | null>>;
}

function yearBooks(book: GkBook): Map<number, YearBook> {
  const out = new Map<number, YearBook>();
  const kouById = new Map<string, LifecycleKou>();
  for (const k of book.kous) {
    if (k.requestOnly) continue;
    kouById.set(k.id, k);
    const y = out.get(k.year) ?? out.set(k.year, { general: [], specials: [], mokuOf: new Map() }).get(k.year)!;
    if (k.account === 'general') y.general.push(k);
    else {
      const key = nameKey(k.specialAccount);
      let s = y.specials.find(x => x.key === key);
      if (!s) { s = { name: `${key}特別会計`, key, kous: [] }; y.specials.push(s); }
      s.kous.push(k);
    }
  }
  for (const y of out.values()) y.specials.sort((a, b) => b.name.length - a.name.length);
  for (const [kouId, name, budget] of book.moku) {
    const k = kouById.get(kouId);
    if (!k) continue;
    const y = out.get(k.year)!;
    const m = y.mokuOf.get(kouId) ?? y.mokuOf.set(kouId, new Map()).get(kouId)!;
    const key = gkMokuText(name).key;
    const prev = m.get(key);
    m.set(key, prev === undefined ? budget : prev === null ? budget : budget === null ? prev : prev + budget);
  }
  return out;
}

/**
 * 会計区分の文字から、その年度の予算書の項の候補。一般会計は府省庁で絞り、特別会計は会計と、会計の名前の後ろに勘定が書いてあれば勘定で絞る。
 * `only` は、目の欄の後ろの括弧にある会計・勘定の名前（「庁費(雇用勘定)」）。あれば、その会計・勘定の項だけにする（それで候補が無くなるときは使わない）。
 * 会計区分から、その年度の予算書の会計が 1 つも分からなければ null。
 */
function accountKous(y: YearBook, accountText: string, ministry: string, only: readonly string[]): LifecycleKou[] | null {
  const text = nameKey(accountText);
  const collect = (only: readonly string[]): LifecycleKou[] | null => {
    let rest = text;
    const out: LifecycleKou[] = [];
    let found = false;
    if (rest.includes('一般会計')) {
      found = true;
      // 府省庁は、予算書の所管か組織（内閣官房 → 内閣の内閣官房、警察庁 → 内閣府の警察庁 など）
      if (only.length === 0 || only.includes('一般会計')) out.push(...y.general.filter(k => nameKey(k.ministry) === ministry || nameKey(k.org) === ministry));
      rest = rest.replace(/一般会計/gu, '');
    }
    for (const s of y.specials) {
      if (!rest.includes(s.name)) continue;
      found = true;
      const subs = [...new Set(s.kous.map(k => nameKey(k.subAccount)).filter(a => a !== ''))];
      // 会計の名前のすぐ後ろに書いてある勘定（「…特別会計雇用勘定」）
      const named = subs.filter(a => rest.includes(`${s.name}${a}`));
      rest = rest.split(s.name).join('');
      let allowed = named;
      if (only.length > 0) {
        if (only.includes(s.name) || only.includes(s.key)) { /* 会計の名前だけ。勘定は会計区分のまま */ }
        else {
          const o = subs.filter(a => only.includes(a) && (named.length === 0 || named.includes(a)));
          if (o.length === 0) continue;
          allowed = o;
        }
      }
      out.push(...s.kous.filter(k => allowed.length === 0 || allowed.includes(nameKey(k.subAccount))));
    }
    return found ? out : null;
  };
  const narrowed = only.length > 0 ? collect(only) : null;
  return narrowed !== null && narrowed.length > 0 ? narrowed : collect([]);
}

/**
 * @param budget 1 つの版の 2-2 の行（予算年度は版の年度）
 * @param overview 同じ版の 1-2 の行（会計区分・府省庁・局・庁）
 * @param rsKouNamesOf シート行 → その事業がつながる RS の予算事業 ID の、2-2 にある項名（`nameKey`）。RS につながらない事業は空
 */
export function buildGkMokuLink(edition: number, budget: readonly Rec[], overview: readonly Rec[], book: GkBook | ReturnType<typeof gkBookIndex>, rsKouNamesOf: (sheetRow: string) => ReadonlySet<string>): GkMokuLinkRow[] {
  const books = 'byYear' in book ? book.byYear : yearBooks(book);
  const ovOf = new Map(overview.map(r => [r['旧DB:シート行'] ?? '', r]));
  const out: GkMokuLinkRow[] = [];
  for (const r of budget) {
    const sheetRow = r['旧DB:シート行'] ?? '';
    const year = Number(r['予算年度']);
    const ov = ovOf.get(sheetRow);
    if (!ov) throw new Error(`2-2 の行が 1-2 に無い: ${edition} ${sheetRow}`);
    const moku = (r['目'] ?? '').trim();
    const yen = yenOf(r['予算額(歳出予算項目ごと)']);
    const row: GkMokuLinkRow = { edition, sheetRow, year, kind: r['予算種別'] ?? '', moku, status: 'noBook', kouId: '', candidates: [], yen };
    out.push(row);
    const y = books.get(year);
    if (!y) continue;
    const text = gkMokuText(moku);
    if (text.tag === '事項') { row.status = 'notMoku'; continue; }
    const ministry = nameKey(ov['府省庁']);
    const pool = accountKous(y, ov['旧DB:会計区分'] ?? '', ministry, text.accounts);
    if (pool === null) { row.status = 'noAccount'; continue; }
    const kouCands = (): LifecycleKou[] => pool.filter(k => nameKey(k.name) === text.key);
    // 項の欄がある版（2023 年度版から）: その会計・府省庁で、その名前の項が 1 つなら結ぶ。無い・複数なら、目名で探す
    const kouText = nameKey(r['項']);
    if (kouText !== '') {
      const ks = pool.filter(k => nameKey(k.name) === kouText);
      if (ks.length === 1) { row.status = 'kou'; row.kouId = ks[0]!.id; row.candidates = [ks[0]!.id]; continue; }
    }
    if (text.tag === '項') {
      const ks = kouCands();
      row.candidates = ks.map(k => k.id);
      if (ks.length === 1) { row.status = 'kouName'; row.kouId = ks[0]!.id; } else row.status = ks.length === 0 ? 'noMoku' : 'kouNameAmbiguous';
      continue;
    }
    const cands = pool.filter(k => y.mokuOf.get(k.id)?.has(text.key));
    row.candidates = cands.map(k => k.id);
    if (cands.length === 1) { row.status = 'moku'; row.kouId = cands[0]!.id; continue; }
    if (cands.length > 1) {
      const pick = (status: GkMokuBasis, ks: LifecycleKou[]): boolean => {
        if (ks.length !== 1) return false;
        row.status = status;
        row.kouId = ks[0]!.id;
        return true;
      };
      const fit = yen === null ? [] : cands.filter(k => { const b = y.mokuOf.get(k.id)!.get(text.key); return b !== null && b !== undefined && b * 1000 >= yen; });
      const rsKou = rsKouNamesOf(sheetRow);
      const bureau = nameKey(ov['局・庁']);
      // 確かな順に: 同じ事業の RS の項名（今の項名。改名した項では外れる）、局・庁と組織、予算書の目の額。RS の 2-2 の項名と照らすと、局・庁は 92%、額は 77% が合った（rs-link.md）
      if (pick('mokuRsKou', cands.filter(k => rsKou.has(nameKey(k.name)))) || pick('mokuBureau', cands.filter(k => bureau !== '' && nameKey(k.org) === bureau)) || pick('mokuAmount', fit)) continue;
      row.status = 'ambiguous';
      continue;
    }
    if (SONOTA.has(text.key) || /^その他\(/u.test(text.key)) { row.status = 'sonota'; continue; }
    // 目の欄に項名が書いてある行（公共事業に多い）
    const ks = kouCands();
    row.candidates = ks.map(k => k.id);
    if (ks.length === 1) { row.status = 'kouName'; row.kouId = ks[0]!.id; } else row.status = ks.length === 0 ? 'noMoku' : 'kouNameAmbiguous';
  }
  return out;
}

/** 予算書の索引を 1 度だけ作る（版ごとに `buildGkMokuLink` を呼ぶとき） */
export function gkBookIndex(book: GkBook): { byYear: Map<number, YearBook> } {
  return { byYear: yearBooks(book) };
}
