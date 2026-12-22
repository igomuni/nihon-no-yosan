/**
 * 行政事業レビュー（RS）の事業の一覧と、予算書の項・目へのつなぎ（画面の「RS」タブ）。純粋な関数。仕様: docs/guides/rs-link.md、docs/guides/rs-tab.md
 * 画面用のデータ（`rs/jigyo.json.gz`）の型もここに置く。額は円（RS の予算・執行は円単位）。値が無いところは null（0 とは別）。
 */
import { textMatches } from './trend-view.ts';
import type { LifecycleSortDir } from './lifecycle-list.ts';

/** 事業 × 予算年度の額の位置（`RsAmountRow` の 2〜9 番目） */
export const RS_AMOUNTS = [
  { key: 'initial', label: '当初予算', col: 2 },
  { key: 'supp', label: '補正予算', col: 3 },
  { key: 'carryIn', label: '前年度繰越', col: 4 },
  { key: 'reserve', label: '予備費等', col: 5 },
  { key: 'current', label: '歳出予算現額', col: 6 },
  { key: 'spent', label: '執行額', col: 7 },
  { key: 'carryOut', label: '翌年度繰越', col: 8 },
  { key: 'request', label: '翌年度要求額', col: 9 },
] as const;
export type RsAmountKey = (typeof RS_AMOUNTS)[number]['key'];

/** [事業の添字, 予算年度, 当初予算, 補正予算, 前年度からの繰越し, 予備費等, 歳出予算現額, 執行額, 翌年度への繰越し, 翌年度要求額]（RS の 2-1 の合計の行。円） */
export type RsAmountRow = [number, number, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null];
/**
 * 昔の年度（昔の行政事業レビューの予算内訳）を、目名で予算書の項に結んだときの手がかり（`docs/guides/rs-link.md` の「昔の年度（目名でつなぐ）」）。
 * `moku` = その目名の目を持つ項が 1 つ。`mokuAmount` = 候補のうち、予算書の目の額が行の額以上の項が 1 つ。`mokuRsKou` = 候補のうち、同じ事業の RS の項名の項が 1 つ。
 * `mokuBureau` = 候補のうち、組織が局・庁と同じ項が 1 つ。`kouName` = 目の欄に項名が書いてあった。`kou` = 予算内訳の項の欄（2023 年度版から）の名前で結んだ。
 * RS の 2021〜2023 年度のうち、RS の 2-2 で項に結べない事業・年度も、昔の DB の予算内訳で結ぶ（`docs/guides/rs-link.md`）
 */
export type RsOldLinkBasis = 'kou' | 'moku' | 'mokuAmount' | 'mokuRsKou' | 'mokuBureau' | 'kouName';
export const RS_OLD_LINK_BASIS_LABEL: Record<RsOldLinkBasis, string> = {
  kou: '昔の行政事業レビュー（2023 年度版）の予算内訳の項の名前で結んだ',
  moku: '目名で結んだ（府省庁・会計が同じで、その目名の目を持つ項が 1 つ）',
  mokuAmount: '目名で結んだ（その目名の目を持つ項が複数あり、予算書の目の額が、この行の額以上の項が 1 つ）',
  mokuRsKou: '目名で結んだ（その目名の目を持つ項が複数あり、同じ事業の RS（2021 年度以降）にある項名の項が 1 つ）',
  mokuBureau: '目名で結んだ（その目名の目を持つ項が複数あり、組織が局・庁と同じ項が 1 つ）',
  kouName: '目の欄に項名が書いてあり、その項に結んだ（予算書の目には結んでいない）',
};
/**
 * 予算書の項に結べた行: [事業の添字, 予算年度, 項の添字, 目名（空のことがある）, 予算種別（空のことがある）, 予算額（円。空欄は null）, 昔の年度の手がかり]。
 * RS の 2-2 の行は、項名で結ぶので、7 番目は空。昔の年度（2020 年度以前）の行は、昔の DB の予算内訳の行を目名で結んだもので、7 番目に手がかり
 */
export type RsLinkEntry = [number, number, number, string, string, number | null, RsOldLinkBasis | ''];

/** 昔の年度の額の出どころ: [事業の添字, 予算年度, 版（昔の DB の年度版）, 旧事業番号, 府省庁（事業の府省庁と同じなら空）, 事業名（事業の名前と同じなら空）] */
export type RsGyoukakuRef = [number, number, number, string, string, string];

export interface RsJigyoData {
  /** 予算年度（2-1 に行のある年度） */
  years: number[];
  /** 項の id（`LifecycleKou.id`）。`links` が指す */
  kous: string[];
  /** 事業 1 件: [予算事業 ID, 事業名, 府省庁, 局・庁, 主要経費（複数は `|` でつなぐ。空のことがある）] */
  jigyo: [string, string, string, string, string][];
  amounts: RsAmountRow[];
  links: RsLinkEntry[];
  /**
   * 昔の行政事業レビュー（行革事務局の主要事項のデータベース、2014〜2023 年度版）から足した予算年度（`docs/guides/rs-tab.md` の「昔の年度」）。足さないビルドは空。
   * その年度の額は、その年度を持つ最も新しい版の値（元は百万円単位）。事業は、確かなつなぎで、前後が 1 対 1 のときだけ同じ事業として線をつなぐ
   */
  oldYears: number[];
  /** RS に無い（昔の DB にだけある）事業の添字。予算事業 ID の代わりに「旧{最後の版}-{府省庁}-{旧事業番号}」を持つ */
  oldOnly: number[];
  /** 昔の年度の額の出どころ（事業・年度ごと） */
  oldRefs: RsGyoukakuRef[];
  /**
   * 昔の DB にだけある事業のうち、特別会計の「経理」の行（事業名が「経理」で終わる。国債整理基金・財政投融資・外国為替資金。2014・2015 年度版にだけある）の添字。
   * 会計全体の歳出を 1 行に書いたもので、ほかの年度の事業と並べると合計が大きくふくらむ（`RS_ACCOUNT_NOTE`）。無いビルドは空か無し
   */
  accounts?: number[];
}

export interface RsIndex {
  data: RsJigyoData;
  /** 予算事業 ID → 事業の添字 */
  indexOf: ReadonlyMap<string, number>;
  /** 事業の添字 → 年度の額（年度の古い順） */
  amountsOf: ReadonlyMap<number, readonly RsAmountRow[]>;
  /** `${事業の添字}|${予算年度}` → 項に結べた行 */
  linksOf: ReadonlyMap<string, readonly RsLinkEntry[]>;
  /** 執行額が、値のある全事業で 0 の年度（`RS_SPENT_UNFILLED_NOTE`）。画面は、この年度の執行額を値なし（「—」）にする */
  spentUnfilled: ReadonlySet<number>;
  /** 昔の DB にだけある事業の添字 */
  oldOnly: ReadonlySet<number>;
  /** `${事業の添字}|${予算年度}` → 昔の年度の額の出どころ */
  oldRefOf: ReadonlyMap<string, RsGyoukakuRef>;
  /** 昔の年度のうち、目名で予算書の項に結んだ行がある年度（予算書のデータがある年度。今は 2015〜2020） */
  oldLinkYears: ReadonlySet<number>;
  /** 特別会計の経理の行の添字（`RsJigyoData.accounts`） */
  accounts: ReadonlySet<number>;
}

/** 昔の年度の、画面の説明 */
export const RS_OLD_SOURCE = '行政改革・効率化推進事務局「行政事業レビューシートの主要事項のデータベース」';
/** 昔の DB にだけある事業の、画面の説明（ツールチップ） */
export const RS_OLD_ONLY_NOTE = 'RS（2025・2026 年度版）に無い、昔の行政事業レビューにだけある事業（2023 年度版までに終わった事業と、RS の事業に確かにつなげなかった事業）';

/** 特別会計の経理の行の、画面の説明（ツールチップ・フィルタ） */
export const RS_ACCOUNT_NOTE = '特別会計の「経理」の行（国債整理基金・財政投融資・外国為替資金）。会計全体の歳出を 1 行に書いたもので、昔の DB の 2014・2015 年度版にだけある（2016 年度版から無い）。ほかの年度と比べるときは、フィルタで外せる';

/** 執行額が全事業で 0 の年度の、画面の説明（ツールチップ） */
export const RS_SPENT_UNFILLED_NOTE = 'RS の CSV では、この年度の執行額が、値のある全事業で 0。まだ入っていない値なのか、実際に 0 なのかは、CSV から区別できないので、値なしとして扱う';

/** 翌年度繰越の、画面の説明（ツールチップ）。RS の CSV に列が無いので、翌年度の「前年度から繰越し」で代えている */
export const RS_CARRY_OUT_NOTE = 'RS の CSV に列が無いため、同じ事業の翌年度の「前年度から繰越し」で代えた導出値（最後の年度は値なし）';

export function rsIndex(data: RsJigyoData): RsIndex {
  const amountsOf = new Map<number, RsAmountRow[]>();
  for (const a of data.amounts) (amountsOf.get(a[0]) ?? amountsOf.set(a[0], []).get(a[0])!).push(a);
  for (const list of amountsOf.values()) list.sort((x, y) => x[1] - y[1]);
  const linksOf = new Map<string, RsLinkEntry[]>();
  for (const l of data.links) { const k = `${l[0]}|${l[1]}`; (linksOf.get(k) ?? linksOf.set(k, []).get(k)!).push(l); }
  // 執行額: 値のある事業が 1 つ以上あり、0 でない値が 1 つも無い年度
  const spentCol = RS_AMOUNTS.find(m => m.key === 'spent')!.col;
  const seen = new Map<number, { any: boolean; nonZero: boolean }>();
  for (const a of data.amounts) {
    const v = a[spentCol] as number | null;
    if (v === null) continue;
    const e = seen.get(a[1]) ?? seen.set(a[1], { any: false, nonZero: false }).get(a[1])!;
    e.any = true;
    if (v !== 0) e.nonZero = true;
  }
  const spentUnfilled = new Set([...seen].filter(([, e]) => e.any && !e.nonZero).map(([y]) => y));
  const oldRefOf = new Map((data.oldRefs ?? []).map(r => [`${r[0]}|${r[1]}`, r]));
  const oldLinkYears = new Set(data.links.filter(l => l[6]).map(l => l[1]));
  return { data, indexOf: new Map(data.jigyo.map((j, i) => [j[0], i])), amountsOf, linksOf, spentUnfilled, oldOnly: new Set(data.oldOnly ?? []), oldRefOf, oldLinkYears, accounts: new Set(data.accounts ?? []) };
}

export const rsAmount = (row: RsAmountRow, key: RsAmountKey): number | null => row[RS_AMOUNTS.find(m => m.key === key)!.col] as number | null;
/** 画面に出す額。執行額が全事業で 0 の年度（`spentUnfilled`）の執行額は、値なし（null） */
export const rsAmountShown = (index: RsIndex, row: RsAmountRow, key: RsAmountKey): number | null => (key === 'spent' && index.spentUnfilled.has(row[1]) ? null : rsAmount(row, key));

export interface RsListRow {
  /** 事業の添字 */
  idx: number;
  id: string;
  name: string;
  ministry: string;
  bureau: string;
  major: string;
  /** その年度に、予算書の項に結べた項の数（結べた行を持つ項の数）。0 = 結べない */
  kouCount: number;
  /** 昔の DB にだけある事業 */
  oldOnly: boolean;
  /** 特別会計の経理の行（`RsJigyoData.accounts`） */
  account: boolean;
  /** 円。値が無いときは null */
  initial: number | null;
  supp: number | null;
  current: number | null;
  spent: number | null;
  request: number | null;
}

/** 選んだ予算年度の事業の行（2-1 にその年度の行がある事業。項に結べない事業も含める） */
export function rsListRows(index: RsIndex, year: number): RsListRow[] {
  const rows: RsListRow[] = [];
  index.data.jigyo.forEach(([id, name, ministry, bureau, major], idx) => {
    const a = index.amountsOf.get(idx)?.find(x => x[1] === year);
    if (!a) return;
    const kouCount = new Set((index.linksOf.get(`${idx}|${year}`) ?? []).map(l => l[2])).size;
    rows.push({ idx, id, name, ministry, bureau, major, kouCount, oldOnly: index.oldOnly.has(idx), account: index.accounts.has(idx), initial: a[2], supp: a[3], current: a[6], spent: rsAmountShown(index, a, 'spent'), request: a[9] });
  });
  return rows;
}

export interface RsFilters {
  /** 府省庁（空 = すべて）。`[NONE_SELECTED]` の扱いは画面の部品に合わせ、ここでは名前の一致だけ見る */
  ministries: string[];
  /** 予算事業 ID（完全一致。空 = すべて）。昔のみの事業は「旧{最後の版}-{府省庁}-{旧事業番号}」。比べ方は `rsIdKey` */
  id: string;
  bureau: string;
  bureauRegex: boolean;
  name: string;
  nameRegex: boolean;
  /** 項への結び: `linked` = 結べた事業だけ、`unlinked` = 結べない事業だけ */
  link: 'all' | 'linked' | 'unlinked';
  /** 特別会計の経理の行（`RS_ACCOUNT_NOTE`）: `exclude` = 外す */
  accounts: 'include' | 'exclude';
}
export const INITIAL_RS_FILTERS: RsFilters = { ministries: [], id: '', bureau: '', bureauRegex: false, name: '', nameRegex: false, link: 'all', accounts: 'include' };

/** 予算事業 ID の比べ方: 前後の空白を除き、全角の英数字・記号を半角に揃える */
export const rsIdKey = (id: string): string => id.normalize('NFKC').trim();

export function filterRsRows(rows: readonly RsListRow[], f: RsFilters, noneSelected: string): RsListRow[] {
  if (f.ministries.includes(noneSelected)) return [];
  const set = new Set(f.ministries);
  const id = rsIdKey(f.id);
  return rows.filter(r =>
    (set.size === 0 || set.has(r.ministry))
    && (id === '' || rsIdKey(r.id) === id)
    && textMatches(r.bureau, f.bureau, f.bureauRegex)
    && textMatches(r.name, f.name, f.nameRegex)
    && (f.link === 'all' || (f.link === 'linked') === (r.kouCount > 0))
    && (f.accounts !== 'exclude' || !r.account));
}

export type RsSortKey = 'ministry' | 'bureau' | 'name' | 'kou' | 'initial' | 'supp' | 'current' | 'spent' | 'request';
export const RS_TEXT_SORT_KEYS: readonly RsSortKey[] = ['ministry', 'bureau', 'name'];

/** 並べ替え。額の列は、値が無い事業を、向きによらず末尾に置く（0 とは別）。同じ値は事業 ID の数字の順 */
export function sortRsRows(rows: readonly RsListRow[], key: RsSortKey, dir: LifecycleSortDir): RsListRow[] {
  const idOrder = (x: RsListRow, y: RsListRow): number => Number(x.id) - Number(y.id) || x.id.localeCompare(y.id);
  return [...rows].sort((x, y) => {
    if (key === 'ministry' || key === 'bureau' || key === 'name') return dir * x[key].localeCompare(y[key], 'ja') || idOrder(x, y);
    if (key === 'kou') return dir * (x.kouCount - y.kouCount) || idOrder(x, y);
    const a = x[key], b = y[key];
    if (a === null || b === null) return a === b ? idOrder(x, y) : a === null ? 1 : -1;
    return dir * (a - b) || idOrder(x, y);
  });
}
