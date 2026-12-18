/**
 * 行革事務局「主要事項のデータベース」（行政事業レビューシートの Excel、2014〜2023 年度版）の事業シートを、
 * RS システムの CSV（1-2・2-1・2-2・5-1・5-3・5-4）と同じ表・列の形にする。仕様: docs/guides/gyoukaku.md
 *
 * - 列は RS の CSV と同じ名前・順（見出しは NFKC にした形。`readRsCsv` が読む形）。旧 DB にしかない情報は、後ろに「旧DB:」の列を足す
 * - 金額は百万円を円にする（小数第 6 位までの値を、そのまま円の整数にする。Excel の浮動小数の誤差は円未満で丸める）
 * - 値のセルは NFKC にして前後の空白を除く。「-」などの棒だけのセルは空にする。名前・区分の改行は除き、文の改行は LF にする
 * - 読めない値（数の列の文字など）は空にして、元の値を `anomalies` に残す。直さない
 * - RS の列のうち、旧 DB に無いもの・意味が違うもの（予算事業ID、府省庁の建制順、部〜係、会計ごとの列など）は空のまま
 */
import type { Rec } from './csv.ts';
import type { GkColumn, GkField, GkHeaderInfo } from './gyoukaku-headers.ts';

/** 事業シートの 1 行（Excel の行番号と、0 始まりの列位置の値） */
export interface GkRowInput {
  row: number;
  cells: readonly string[];
  /** パーセント表示の書式のセルの列位置（値は割合で入っている） */
  percentCols?: readonly number[];
}

export type GkTableKey = '1-2' | '2-1' | '2-2' | '5-1' | '5-3' | '5-4';
export const GK_TABLE_KEYS: readonly GkTableKey[] = ['1-2', '2-1', '2-2', '5-1', '5-3', '5-4'];

/** 出力のファイル名（RS の CSV の名前の「RS」を「旧DB」にしたもの） */
export const GK_TABLE_NAMES: Record<GkTableKey, string> = {
  '1-2': '基本情報_事業概要等',
  '2-1': '予算・執行_サマリ',
  '2-2': '予算・執行_予算種別・歳出予算項目',
  '5-1': '支出先_支出情報',
  '5-3': '支出先_費目・使途',
  '5-4': '支出先_国庫債務負担行為等による契約',
};

/** 1-2 の、前の版のシートの事業番号（関連する過去のレビューシートの事業番号の、前年度の欄）。1 つのセルに書く様式の元の文字。欄が複数あれば改行でつなぐ */
export const GK_PREV_NUMBER_TEXT = '旧DB:関連する過去の事業番号(前年度)';
/** 同じく、所管府省名・事業番号-1〜3 の欄に分けて書く様式（2018 年度版から）。欄ごとに「所管府省名|番号1|番号2|番号3」、欄が複数あれば改行でつなぐ（全部空の欄は出さない） */
export const GK_PREV_NUMBER_PARTS = '旧DB:関連する過去の事業番号(前年度・欄)';

/** 2-1 の、補正一覧（`GkCorrection`）で直した行の印。直し方と理由。元のセルの値は、この行の額から戻せる（円で書かれていた行なら、額（円）がそのまま元のセルの数） */
export const GK_CORRECTION_COLUMN = '旧DB:補正';

/**
 * 補正一覧の 1 行（`datasets/gyoukaku-v0/corrections.csv`）。元の Excel で、金額の欄（百万円）に別の単位で書いたとみられる事業シートの行。
 * 変換で、その行の 2-1 のすべての金額（当初予算〜執行額・翌年度へ繰越し・補正予算の内訳・翌年度要求）を、書かれていた単位で読む（年度・列を書いた行は、そのセルだけ）。元データは変えない
 */
export interface GkCorrection {
  edition: number;
  sheetRow: number;
  /** 確かめ用（違えば止まる） */
  ministry: string;
  name: string;
  /** 元のセルに書かれていたとみられる単位 */
  unit: GkCorrectionUnit;
  /** 直す予算年度（無ければ行のすべての年度） */
  year?: number;
  /** 直す 2-1 の列（無ければ行のすべての金額の列） */
  column?: string;
  reason: string;
}
export type GkCorrectionUnit = '円' | '千円' | '兆円';
const UNIT_TEXT: Record<GkCorrectionUnit, string> = { 円: '円', 千円: '千円', 兆円: '兆円' };

const COMMON = ['シート種別', '事業年度', '予算事業ID', '事業名', '府省庁の建制順', '政策所管府省庁', '府省庁', '局・庁', '部', '課', '室', '班', '係'] as const;

/** RS の CSV の列（NFKC にした見出し）と、後ろに足す旧 DB の列 */
export const GK_COLUMNS: Record<GkTableKey, readonly string[]> = {
  '1-2': [...COMMON.slice(0, 13), '事業の目的', '現状・課題', '事業の概要', '事業概要URL', '事業区分', '事業開始年度', '開始年度不明', '事業終了(予定)年度', '終了予定なし', '主要経費', '備考',
    '実施方法ー直接実施', '実施方法ー補助', '実施方法ー負担', '実施方法ー交付', '実施方法ー分担金・拠出金', '実施方法ーその他', '旧事業番号', '整理表表示順',
    '旧DB:シート行', '旧DB:府省庁ORDER', '旧DB:担当課室', '旧DB:会計区分', '旧DB:主要政策・施策', '旧DB:実施方法', '旧DB:事業開始年度', '旧DB:事業終了(予定)年度', '旧DB:事業開始・終了(予定)年度',
    GK_PREV_NUMBER_TEXT, GK_PREV_NUMBER_PARTS],
  '2-1': [...COMMON, '予算年度', '当初予算(一般会計・特別会計合計)', '補正予算(一般会計・特別会計合計)', '前年度から繰越し(一般会計・特別会計合計)', '予備費等(一般会計・特別会計合計)',
    '計(一般会計・特別会計歳出予算現額合計)', '執行額(一般会計・特別会計合計)', '執行率', '翌年度要求額(一般会計・特別会計合計)', '主な増減理由', 'その他特記事項',
    '会計区分', '会計', '勘定', '当初予算', '第1次補正予算', '第2次補正予算', '第3次補正予算', '第4次補正予算', '第5次補正予算', '前年度から繰越し', '予備費等1', '予備費等2', '予備費等3', '予備費等4',
    '歳出予算現額', '執行額', '翌年度要求額', '要望額', '備考',
    '旧DB:シート行', '旧DB:翌年度へ繰越し', '旧DB:当初予算+補正予算に対する執行額の割合', '旧DB:第1次補正予算(内)', '旧DB:第2次補正予算(内)', '旧DB:第3次補正予算(内)', '旧DB:第4次補正予算(内)', '旧DB:第5次補正予算(内)',
    '旧DB:翌年度要求-前年度から繰越し', '旧DB:翌年度要求-計', GK_CORRECTION_COLUMN],
  '2-2': [...COMMON, '予算年度', '会計区分', '会計', '勘定', '予算種別', '所管', '組織・勘定', '項', '目', '歳出予算項目の補足情報', '予算額(歳出予算項目ごと)', '翌年度要求額(歳出予算項目ごと)', '備考(歳出予算項目ごと)',
    '旧DB:シート行', '旧DB:内訳の行'],
  '5-1': [...COMMON, '支出先ブロック番号', '支出先ブロック名', '支出先の数', '事業を行う上での役割', 'ブロックの合計支出額', '支出先名', '法人番号', '所在地', '法人種別', 'その他支出先', '支出先の合計支出額',
    '契約概要', '金額', '契約方式等', '具体的な契約方式等', '入札者数', '落札率(%)', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(支出額10億円以上)', 'その他の契約',
    '旧DB:シート行', '旧DB:順位', '旧DB:落札率', '旧DB:入札者数'],
  '5-3': [...COMMON, '支出先ブロック番号', '支出先名', '法人番号', '契約概要', '費目', '使途', '金額', '旧DB:シート行', '旧DB:費目・使途の行'],
  '5-4': [...COMMON, '支出先ブロック(国庫債務負担行為等による契約)', '契約先名(国庫債務負担行為等による契約)', '契約先の法人番号(国庫債務負担行為等による契約)', '契約先の所在地(国庫債務負担行為等による契約)',
    '契約先の法人種別(国庫債務負担行為等による契約)', '契約概要(契約名)(国庫債務負担行為等による契約)', 'その他の契約', '契約額(国庫債務負担行為等による契約)', '契約方式等(国庫債務負担行為等による契約)',
    '具体的な契約方式等(国庫債務負担行為等による契約)', '入札者数(応募者数)(国庫債務負担行為等による契約)', '落札率(%)(国庫債務負担行為等による契約)',
    '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)(国庫債務負担行為等による契約)', 'その他の契約(国庫債務負担行為等による契約)',
    '旧DB:シート行', '旧DB:順位', '旧DB:落札率', '旧DB:入札者数'],
};

/** 読めなかった値（空にした）。元の値をそのまま残す */
export interface GkAnomaly {
  year: number;
  sheetRow: number;
  ministry: string;
  name: string;
  table: GkTableKey | '-';
  column: string;
  header: string;
  raw: string;
  reason: string;
}

export interface GkStats {
  /** 事業シートの行（見出しを除く） */
  sheetRows: number;
  /** 事業名の無い行（読み飛ばす） */
  skippedRows: number;
  rows: Record<GkTableKey, number>;
  /** 金額の合計（円。整数の文字） */
  sums: Record<string, string>;
  /** 落札率の割合（1 以下の数）を百分率にした数 */
  bidRateFractions: number;
  /** 実施方法のうち、RS の列に無い区分（委託・請負など）の数 */
  methodOther: Record<string, number>;
  /** 予算内訳の行の合計が「計」と違う事業の数（当初予算・要求） */
  breakdownTotalMismatch: { initial: number; request: number };
  /** 費目・使途の行の合計が「計」と違うブロックの数 */
  himokuTotalMismatch: number;
  /** 補正一覧（`GkCorrection`）で金額の単位を読み替えた事業シートの行の数 */
  corrected: number;
}

export interface GkConverted {
  year: number;
  tables: Record<GkTableKey, Rec[]>;
  anomalies: GkAnomaly[];
  stats: GkStats;
}

// ---- 値の読み方 ----

const DASH_ONLY = /^[\s\-‐‑‒–—―−ーｰ\u00ad]+$/u;

/** 棒だけのセル（「-」「－」「―」など）は値なし */
export function isDash(s: string): boolean {
  return DASH_ONLY.test(s);
}

/** 名前・区分の値: NFKC、改行を除く、前後の空白を除く。棒だけなら空 */
export function gkLine(raw: string | undefined): string {
  const t = (raw ?? '').normalize('NFKC').replace(/\r?\n|\r/gu, '').trim();
  return t === '' || isDash(t) ? '' : t;
}

/** 文の値: NFKC、改行は LF、前後の空白を除く。棒だけなら空 */
export function gkText(raw: string | undefined): string {
  const t = (raw ?? '').normalize('NFKC').replace(/\r\n?/gu, '\n').trim();
  return t === '' || isDash(t) ? '' : t;
}

type Parsed = { ok: true; value: string } | { ok: false; reason: string };
const EMPTY: Parsed = { ok: true, value: '' };

const NUMBER = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/iu;
const GROUPED = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/u;

/** 数のセル・数の文字を数にする（カンマは 3 桁区切りだけ。▲・△ は負）。読めなければ null */
function toNumber(raw: string): number | null {
  let t = raw.normalize('NFKC').replace(/\s/gu, '');
  if (/^[▲△]/u.test(t)) t = '-' + t.slice(1).replace(/^-/u, '');
  if (GROUPED.test(t)) t = t.replace(/,/gu, '');
  if (!NUMBER.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** 百万円の値を円（整数の文字）にする。小数第 7 位以下（円未満）は丸める */
export function millionToYen(raw: string | undefined): Parsed {
  const t = gkLine(raw);
  if (t === '') return EMPTY;
  const v = toNumber(t);
  if (v === null) return { ok: false, reason: '金額が数でない' };
  if (Math.abs(v) >= 1e15) return { ok: false, reason: '金額が大きすぎる' };
  const fixed = v.toFixed(6);
  const neg = fixed.startsWith('-');
  const digits = fixed.replace(/^-/u, '').replace('.', '').replace(/^0+(?=\d)/u, '');
  return { ok: true, value: neg && digits !== '0' ? `-${digits}` : digits };
}

/** 百万円の欄に、別の単位で書かれたとみられる値を円（整数の文字）にする（補正一覧の行だけ。`GkCorrection`） */
export function unitToYen(raw: string | undefined, unit: GkCorrectionUnit): Parsed {
  if (unit === '兆円') {
    // 兆円 = 百万円 × 1,000,000。百万円として読んだ円の値に 0 を 6 つ足す
    const p = millionToYen(raw);
    return p.ok && p.value !== '' && p.value !== '0' ? { ok: true, value: `${p.value}000000` } : p;
  }
  const t = gkLine(raw);
  if (t === '') return EMPTY;
  const v = toNumber(t);
  if (v === null) return { ok: false, reason: '金額が数でない' };
  const yen = Math.round(unit === '千円' ? v * 1000 : v);
  if (!Number.isSafeInteger(yen)) return { ok: false, reason: '金額が大きすぎる' };
  return { ok: true, value: String(yen === 0 ? 0 : yen) };
}

/** 執行率など（旧 DB は割合 0.875 で入っている）を、RS と同じ百分率・小数 1 桁にする。「95.1%」の文字も読む */
export function fractionToPercent1(raw: string | undefined): Parsed {
  const t = gkLine(raw);
  if (t === '') return EMPTY;
  const pct = /^(-?\d+(?:\.\d+)?)%$/u.exec(t.replace(/\s/gu, ''));
  if (pct?.[1]) return { ok: true, value: Number(pct[1]).toFixed(1) };
  const v = toNumber(t);
  if (v === null) return { ok: false, reason: '率が数でない' };
  return { ok: true, value: (v * 100).toFixed(1) };
}

/**
 * 落札率を RS と同じ百分率・小数 3 桁にする。旧 DB は多くが百分率（89.5）だが、割合（0.895）も混じる。
 * パーセント書式のセルと、1 以下の数は割合とみなして 100 倍する（落札率 1% 以下は現実的でないため）
 */
export function bidRate(raw: string | undefined, percentStyled: boolean): Parsed & { fraction?: boolean } {
  const t = gkLine(raw);
  if (t === '') return EMPTY;
  const pct = /^(-?\d+(?:\.\d+)?)%$/u.exec(t.replace(/\s/gu, ''));
  if (pct?.[1]) return { ok: true, value: Number(pct[1]).toFixed(3) };
  const v = toNumber(t);
  if (v === null) return { ok: false, reason: '落札率が数でない' };
  if (percentStyled || (v > 0 && v <= 1)) return { ok: true, value: (v * 100).toFixed(3), fraction: true };
  return { ok: true, value: v.toFixed(3) };
}

/** 入札者数（整数） */
export function bidders(raw: string | undefined): Parsed {
  const t = gkLine(raw);
  if (t === '') return EMPTY;
  const v = toNumber(t);
  if (v === null || !Number.isInteger(v) || v < 0) return { ok: false, reason: '入札者数が整数でない' };
  return { ok: true, value: String(v) };
}

/** 法人番号（13 桁） */
export function corpNumber(raw: string | undefined): Parsed {
  const t = gkLine(raw).replace(/\s/gu, '');
  if (t === '') return EMPTY;
  if (/^\d{13}$/u.test(t)) return { ok: true, value: t };
  const v = NUMBER.test(t) ? Number(t) : NaN;
  if (Number.isInteger(v) && v >= 1e12 && v < 1e13) return { ok: true, value: String(v) };
  return { ok: false, reason: '法人番号が 13 桁の数でない' };
}

const ERA: Record<string, number> = { 昭和: 1925, 平成: 1988, 令和: 2018 };

/** 「平成27年度」「2020年度」「令和元年度」を西暦にする。ほかの形は null */
export function parseNendo(raw: string | undefined): number | null {
  const t = gkLine(raw).replace(/\s/gu, '');
  const w = /^(昭和|平成|令和)(\d{1,2}|元)年度?$/u.exec(t);
  if (w?.[1] && w[2]) return (ERA[w[1]] ?? 0) + (w[2] === '元' ? 1 : Number(w[2]));
  const s = /^(\d{4})年度?$/u.exec(t);
  if (s?.[1]) return Number(s[1]);
  // 元号の無い 2 桁（2014 年度版の「22年度～27年度」）は、見出しと同じく 11 以上を平成、10 以下を令和とみなす
  const n = /^(\d{1,2})年度$/u.exec(t);
  if (n?.[1]) return Number(n[1]) >= 11 ? 1988 + Number(n[1]) : 2018 + Number(n[1]);
  return null;
}

/**
 * 2014 年度版の「事業開始・終了(予定)年度」（1 列）を、開始と終了に分ける。
 * 「平成24年度～平成27年度（予定）」「平成23年度・終了（予定）なし」「開始年度：平成25年度\n終了(予定)年度：終了予定なし」の形を読む。終了の後ろの「(予定)」は除く
 */
export function splitStartEnd(raw: string | undefined): [string, string] {
  const t = (raw ?? '').normalize('NFKC').replace(/[\s\u3000]/gu, '');
  const labeled = /^開始年度:(.*?)終了\(予定\)年度:(.*)$/u.exec(t);
  const [a = '', b = ''] = labeled ? [labeled[1], labeled[2]] : t.split(/[～~〜・]/u);
  return [a, b.replace(/\(予定\)$/u, '')];
}

const NO_END = new Set(['終了予定なし', '終了(予定)なし', 'なし']);
const START_UNKNOWN = new Set(['不明']);

/** 事業開始年度・終了年度を RS の 4 列にする。読めない形は空のまま（元の文字は旧DB の列に残す） */
export function startEnd(start: string, end: string): { start: string; startUnknown: string; end: string; noEnd: string; ok: [boolean, boolean] } {
  const s = gkLine(start).replace(/\s/gu, '');
  const e = gkLine(end).replace(/\s/gu, '');
  const sy = parseNendo(s);
  const ey = parseNendo(e);
  const out = { start: '', startUnknown: '', end: '', noEnd: '', ok: [true, true] as [boolean, boolean] };
  if (sy !== null) { out.start = String(sy); out.startUnknown = 'FALSE'; }
  else if (START_UNKNOWN.has(s)) out.startUnknown = 'TRUE';
  else if (s !== '') out.ok[0] = false;
  if (ey !== null) { out.end = String(ey); out.noEnd = 'FALSE'; }
  else if (NO_END.has(e)) out.noEnd = 'TRUE';
  else if (e !== '') out.ok[1] = false;
  return out;
}

const METHODS = ['直接実施', '補助', '負担', '交付', '分担金・拠出金', 'その他'] as const;

/** 実施方法（「直接実施、委託・請負」）を RS の 6 列の印にする。RS の列に無い区分（委託・請負など）は印を付けず、返す */
export function methodFlags(raw: string | undefined): { flags: Record<string, string>; other: string[] } {
  const t = gkLine(raw);
  const flags: Record<string, string> = Object.fromEntries(METHODS.map(m => [`実施方法ー${m}`, '']));
  const other: string[] = [];
  if (t === '') return { flags, other };
  for (const p of t.split(/[、,]/u).map(s => s.trim()).filter(Boolean)) {
    if ((METHODS as readonly string[]).includes(p)) flags[`実施方法ー${p}`] = '1';
    else other.push(p);
  }
  return { flags, other };
}

// ---- 列の引き方 ----

interface Index {
  single: Map<GkField, GkColumn>;
  parts: GkColumn[];
  /** 前年度の事業番号の欄（欄の順） */
  prevText: GkColumn[];
  prevParts: Map<number, Map<number, GkColumn>>;
  budget: Map<number, Map<GkField, GkColumn>>;
  hosei: Map<number, Map<number, GkColumn>>;
  request: Map<GkField, GkColumn>;
  breakdown: Map<number, Map<GkField, GkColumn>>;
  breakdownSingle: Map<GkField, GkColumn>;
  spend: Map<string, { block?: string; rank?: number; row?: number; cols: Map<GkField, GkColumn> }>;
  himoku: Map<string, Map<number, Map<GkField, GkColumn>>>;
  himokuTotal: Map<string, GkColumn>;
  kokko: Map<number, Map<GkField, GkColumn>>;
}

function indexColumns(columns: readonly GkColumn[]): Index {
  const ix: Index = { single: new Map(), parts: [], prevText: [], prevParts: new Map(), budget: new Map(), hosei: new Map(), request: new Map(), breakdown: new Map(), breakdownSingle: new Map(), spend: new Map(), himoku: new Map(), himokuTotal: new Map(), kokko: new Map() };
  const sub = <K, V>(m: Map<K, V>, k: K, mk: () => V): V => { let v = m.get(k); if (!v) m.set(k, (v = mk())); return v; };
  for (const c of columns) {
    const f = c.field;
    if (f === '事業番号' && c.part !== undefined) ix.parts.push(c);
    else if (f === '前年度の事業番号') {
      if (c.part === undefined) ix.prevText.push(c);
      else sub(ix.prevParts, c.slot ?? 0, () => new Map()).set(c.part, c);
    }
    else if (f === '補正予算内訳') sub(ix.hosei, c.year ?? 0, () => new Map()).set(c.hosei ?? 0, c);
    else if (f.startsWith('要求-')) ix.request.set(f, c);
    else if (f.startsWith('内訳-')) {
      if (c.row !== undefined) sub(ix.breakdown, c.row, () => new Map()).set(f, c);
      else ix.breakdownSingle.set(f, c);
    } else if (f.startsWith('費目使途-')) {
      const b = c.block ?? '';
      if (f === '費目使途-計') ix.himokuTotal.set(b, c);
      else sub(sub(ix.himoku, b, () => new Map()), c.row ?? 0, () => new Map()).set(f, c);
    } else if (f.startsWith('支出先-')) {
      const key = c.block !== undefined ? `${c.block}|${c.rank}` : `row|${c.row}`;
      sub(ix.spend, key, () => ({ ...(c.block !== undefined ? { block: c.block, rank: c.rank ?? 0 } : { row: c.row ?? 0 }), cols: new Map() })).cols.set(f, c);
    } else if (f.startsWith('国庫-')) sub(ix.kokko, c.rank ?? 0, () => new Map()).set(f, c);
    else if (c.year !== undefined) sub(ix.budget, c.year, () => new Map()).set(f, c);
    else ix.single.set(f, c);
  }
  return ix;
}

const sumAdd = (sums: Record<string, string>, key: string, yen: string): void => {
  if (yen === '') return;
  sums[key] = (BigInt(sums[key] ?? '0') + BigInt(yen)).toString();
};

/**
 * 事業シートを RS の CSV の形の表にする
 * @param corrections 補正一覧（この版の行だけ使う）。行が無い、府省庁・事業名が違う、同じ行が 2 つあれば止まる
 */
export function convertGk(info: GkHeaderInfo, rows: readonly GkRowInput[], corrections: readonly GkCorrection[] = []): GkConverted {
  const Y = info.base;
  const fixOf = new Map<number, GkCorrection[]>();
  for (const c of corrections) {
    if (c.edition !== Y) continue;
    const list = fixOf.get(c.sheetRow) ?? fixOf.set(c.sheetRow, []).get(c.sheetRow)!;
    if (list.some(o => (o.year === undefined || c.year === undefined || o.year === c.year) && (o.column === undefined || c.column === undefined || o.column === c.column))) throw new Error(`補正一覧で、同じセルを直す行が 2 つある: ${Y} ${c.sheetRow}`);
    list.push(c);
  }
  const fixUsed = new Set<GkCorrection>();
  const ix = indexColumns(info.columns);
  const tables: Record<GkTableKey, Rec[]> = { '1-2': [], '2-1': [], '2-2': [], '5-1': [], '5-3': [], '5-4': [] };
  const anomalies: GkAnomaly[] = [];
  const stats: GkStats = {
    sheetRows: rows.length, skippedRows: 0, rows: { '1-2': 0, '2-1': 0, '2-2': 0, '5-1': 0, '5-3': 0, '5-4': 0 }, sums: {},
    bidRateFractions: 0, methodOther: {}, breakdownTotalMismatch: { initial: 0, request: 0 }, himokuTotalMismatch: 0, corrected: 0,
  };
  ix.parts.sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  ix.prevText.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
  const budgetYears = [...ix.budget.keys()].sort((a, b) => a - b);
  for (const [y] of ix.hosei) if (!ix.budget.has(y)) throw new Error(`補正予算内訳の年度 ${y} に、予算額の列が無い`);
  const blockOrder = [...ix.spend.values()];
  const himokuBlocks = [...ix.himoku.keys()];

  for (const r of rows) {
    const cell = (c: GkColumn | undefined): string => (c ? (r.cells[c.index] ?? '') : '');
    const sf = (f: GkField): string => cell(ix.single.get(f));
    const name = gkLine(sf('事業名'));
    const ministry = gkLine(sf('府省庁'));
    const bad = (table: GkAnomaly['table'], column: string, c: GkColumn | undefined, reason: string): void => {
      anomalies.push({ year: Y, sheetRow: r.row, ministry, name, table, column, header: c?.raw.replace(/\r?\n/gu, ' ') ?? '', raw: cell(c), reason });
    };
    if (name === '') {
      if (r.cells.some(v => gkLine(v) !== '')) bad('-', '事業名', ix.single.get('事業名'), '事業名が無い行（読み飛ばした）');
      stats.skippedRows++;
      continue;
    }
    /** 値を読む。読めなければ空にして記録 */
    const get = (table: GkTableKey, column: string, c: GkColumn | undefined, parse: (s: string) => Parsed): string => {
      if (!c) return '';
      const p = parse(cell(c));
      if (p.ok) return p.value;
      bad(table, column, c, p.reason);
      return '';
    };
    const common = (): Rec => ({
      シート種別: 'レビューシート', 事業年度: String(Y), 予算事業ID: '', 事業名: name, 府省庁の建制順: '', 政策所管府省庁: '', 府省庁: ministry,
      '局・庁': gkLine(sf('担当部局庁')), 部: '', 課: '', 室: '', 班: '', 係: '',
    });
    const sheetRow = String(r.row);
    const fixes = fixOf.get(r.row) ?? [];
    for (const fix of fixes) if (fix.ministry !== ministry || fix.name !== name) throw new Error(`補正一覧の行が事業シートと違う: ${Y} ${r.row} 「${fix.ministry} ${fix.name}」と「${ministry} ${name}」`);

    // 1-2 事業概要等
    {
      const combined = gkLine(sf('事業開始・終了(予定)年度'));
      let startRaw = sf('事業開始年度');
      let endRaw = sf('事業終了(予定)年度');
      if (ix.single.has('事業開始・終了(予定)年度')) {
        [startRaw, endRaw] = splitStartEnd(combined);
      }
      const se = startEnd(startRaw, endRaw);
      if (!se.ok[0]) bad('1-2', '事業開始年度', ix.single.get('事業開始年度') ?? ix.single.get('事業開始・終了(予定)年度'), '事業開始年度が読めない');
      if (!se.ok[1]) bad('1-2', '事業終了(予定)年度', ix.single.get('事業終了(予定)年度') ?? ix.single.get('事業開始・終了(予定)年度'), '事業終了(予定)年度が読めない');
      const m = methodFlags(sf('実施方法'));
      for (const o of m.other) stats.methodOther[o] = (stats.methodOther[o] ?? 0) + 1;
      const number = ix.parts.length > 0
        ? ix.parts.map(c => gkLine(cell(c))).filter(Boolean).join('-')
        : gkLine(sf('事業番号'));
      tables['1-2'].push({
        ...common(),
        事業の目的: gkText(sf('事業の目的')), '現状・課題': gkText(sf('現状・課題')), 事業の概要: gkText(sf('事業概要')), 事業概要URL: gkLine(sf('事業概要URL')), 事業区分: '',
        事業開始年度: se.start, 開始年度不明: se.startUnknown, '事業終了(予定)年度': se.end, 終了予定なし: se.noEnd, 主要経費: gkLine(sf('主要経費')), 備考: '',
        ...m.flags, 旧事業番号: number, 整理表表示順: '',
        '旧DB:シート行': sheetRow, '旧DB:府省庁ORDER': gkLine(sf('府省庁ORDER')), '旧DB:担当課室': gkLine(sf('担当課室')), '旧DB:会計区分': gkLine(sf('会計区分')),
        '旧DB:主要政策・施策': gkLine(sf('主要政策・施策')), '旧DB:実施方法': gkLine(sf('実施方法')), '旧DB:事業開始年度': gkLine(sf('事業開始年度')),
        '旧DB:事業終了(予定)年度': gkLine(sf('事業終了(予定)年度')), '旧DB:事業開始・終了(予定)年度': combined,
        [GK_PREV_NUMBER_TEXT]: ix.prevText.map(c => gkText(cell(c))).filter(Boolean).join('\n'),
        [GK_PREV_NUMBER_PARTS]: [...ix.prevParts.keys()].sort((a, b) => a - b)
          .map(slot => [0, 1, 2, 3].map(n => gkLine(cell(ix.prevParts.get(slot)?.get(n))).replace(/\|/gu, '｜')))
          .filter(v => v.some(x => x !== '')).map(v => v.join('|')).join('\n'),
      });
    }

    // 2-1 予算・執行のサマリ（年度ごと）
    for (const y of budgetYears) {
      const b = ix.budget.get(y) ?? new Map<GkField, GkColumn>();
      /** 2-1 の金額の読み方（補正一覧のセルは、書かれていた単位で読む） */
      const applied: GkCorrection[] = [];
      const money = (col: string) => (s: string): Parsed => {
        const fix = fixes.find(f => (f.year === undefined || f.year === y) && (f.column === undefined || f.column === col));
        if (!fix) return millionToYen(s);
        const p = unitToYen(s, fix.unit);
        if (p.ok && p.value !== '') { fixUsed.add(fix); if (!applied.includes(fix)) applied.push(fix); }
        return p;
      };
      const yen = (col: string, f: GkField): string => get('2-1', col, b.get(f), money(col));
      const rec: Rec = {
        ...common(), 予算年度: String(y),
        '当初予算(一般会計・特別会計合計)': yen('当初予算(一般会計・特別会計合計)', '当初予算'),
        '補正予算(一般会計・特別会計合計)': yen('補正予算(一般会計・特別会計合計)', '補正予算'),
        '前年度から繰越し(一般会計・特別会計合計)': yen('前年度から繰越し(一般会計・特別会計合計)', '前年度から繰越し'),
        '予備費等(一般会計・特別会計合計)': yen('予備費等(一般会計・特別会計合計)', '予備費等'),
        '計(一般会計・特別会計歳出予算現額合計)': yen('計(一般会計・特別会計歳出予算現額合計)', '計'),
        '執行額(一般会計・特別会計合計)': yen('執行額(一般会計・特別会計合計)', '執行額'),
        執行率: get('2-1', '執行率', b.get('執行率'), fractionToPercent1),
        '旧DB:シート行': sheetRow,
        '旧DB:翌年度へ繰越し': yen('旧DB:翌年度へ繰越し', '翌年度へ繰越し'),
        '旧DB:当初予算+補正予算に対する執行額の割合': get('2-1', '旧DB:当初予算+補正予算に対する執行額の割合', b.get('当初予算+補正予算に対する執行額の割合'), fractionToPercent1),
      };
      for (const [n, c] of ix.hosei.get(y) ?? []) rec[`旧DB:第${n}次補正予算(内)`] = get('2-1', `旧DB:第${n}次補正予算(内)`, c, money(`旧DB:第${n}次補正予算(内)`));
      if (y === Y) {
        rec['翌年度要求額(一般会計・特別会計合計)'] = get('2-1', '翌年度要求額(一般会計・特別会計合計)', ix.request.get('要求-当初予算'), money('翌年度要求額(一般会計・特別会計合計)'));
        rec['旧DB:翌年度要求-前年度から繰越し'] = get('2-1', '旧DB:翌年度要求-前年度から繰越し', ix.request.get('要求-前年度から繰越し'), money('旧DB:翌年度要求-前年度から繰越し'));
        rec['旧DB:翌年度要求-計'] = get('2-1', '旧DB:翌年度要求-計', ix.request.get('要求-計'), money('旧DB:翌年度要求-計'));
        rec['主な増減理由'] = gkText(cell(ix.breakdownSingle.get('内訳-主な増減理由')));
      }
      const filled = Object.entries(rec).some(([k, v]) => v !== '' && !(k in common()) && k !== '予算年度' && k !== '旧DB:シート行');
      if (!filled) continue;
      if (applied.length > 0) rec[GK_CORRECTION_COLUMN] = applied.map(fix => `${fix.column === undefined ? '' : `${fix.column}: `}百万円の欄に${UNIT_TEXT[fix.unit]}で書かれていたとみられ、${UNIT_TEXT[fix.unit]}として読んだ（元のセルの値は${fix.unit === '円' ? '、この行の額（円）と同じ数' : ` この行の額（円）÷ ${fix.unit === '千円' ? '1,000' : '1,000,000,000,000'}`}）。${fix.reason}`).join('\n');
      tables['2-1'].push(rec);
      sumAdd(stats.sums, `2-1:当初予算:${y}`, rec['当初予算(一般会計・特別会計合計)'] ?? '');
      sumAdd(stats.sums, `2-1:執行額:${y}`, rec['執行額(一般会計・特別会計合計)'] ?? '');
      if (y === Y) sumAdd(stats.sums, `2-1:翌年度要求額:${y + 1}`, rec['翌年度要求額(一般会計・特別会計合計)'] ?? '');
    }

    // 2-2 予算内訳（当初予算と翌年度要求の目ごと）
    {
      const hasKouMoku = [...ix.breakdown.values()].some(m => m.has('内訳-項・目'));
      let kou = '';
      let sumInit = 0n;
      let sumReq = 0n;
      let anyInit = false;
      let anyReq = false;
      for (const k of [...ix.breakdown.keys()].sort((a, b) => a - b)) {
        const m = ix.breakdown.get(k) ?? new Map<GkField, GkColumn>();
        const initCol = m.get('内訳-当初予算');
        const reqCol = m.get('内訳-要求');
        if (initCol?.year !== undefined && initCol.year !== Y) throw new Error(`予算内訳の当初予算の年度 ${initCol.year} が版の年度 ${Y} と違う`);
        if (reqCol?.year !== undefined && reqCol.year !== Y + 1) throw new Error(`予算内訳の要求の年度 ${reqCol.year} が版の翌年度 ${Y + 1} と違う`);
        const init = get('2-2', '予算額(歳出予算項目ごと)', initCol, millionToYen);
        const req = get('2-2', '翌年度要求額(歳出予算項目ごと)', reqCol, millionToYen);
        if (init !== '') { sumInit += BigInt(init); anyInit = true; }
        if (req !== '') { sumReq += BigInt(req); anyReq = true; }
        const nameCol = hasKouMoku ? m.get('内訳-項・目') : m.get('内訳-目');
        let item = nameCol ? gkLine(cell(nameCol)) : gkLine(cell(ix.breakdownSingle.get('内訳-その他')));
        let isKou = false;
        if (hasKouMoku) {
          const kouLabel = gkLine(cell(m.get('内訳-項')));
          if (kouLabel === '(項)') isKou = true;
          if (isKou) kou = item;
        }
        const nonzero = (v: string): boolean => v !== '' && v !== '0';
        const amounts = nonzero(init) || nonzero(req);
        if (isKou && !amounts) continue;
        if (!nameCol && !amounts) continue; // 「その他」の行は、額が無ければ出さない
        if (!amounts && item === '') continue;
        if (isKou) item = '';
        tables['2-2'].push({
          ...common(), 予算年度: String(Y), 予算種別: '当初予算', 項: hasKouMoku ? kou : '', 目: item,
          '予算額(歳出予算項目ごと)': init, '翌年度要求額(歳出予算項目ごと)': req, '旧DB:シート行': sheetRow, '旧DB:内訳の行': String(k),
        });
        sumAdd(stats.sums, `2-2:予算額:${Y}`, init);
        sumAdd(stats.sums, `2-2:翌年度要求額:${Y + 1}`, req);
      }
      const totInit = millionToYen(cell(ix.breakdownSingle.get('内訳-計-当初予算')));
      const totReq = millionToYen(cell(ix.breakdownSingle.get('内訳-計-要求')));
      // 1 円未満の差は Excel の丸め。ここでは 1,000 円（0.001 百万円）を超える差だけを数える
      const differs = (tot: Parsed, sum: bigint, any: boolean): boolean => tot.ok && tot.value !== '' && any && (BigInt(tot.value) - sum > 1000n || sum - BigInt(tot.value) > 1000n);
      if (differs(totInit, sumInit, anyInit)) stats.breakdownTotalMismatch.initial++;
      if (differs(totReq, sumReq, anyReq)) stats.breakdownTotalMismatch.request++;
    }

    // 5-1 支出先上位 10 者
    for (const g of blockOrder) {
      const c = (f: GkField): GkColumn | undefined => g.cols.get(f);
      let block = g.block ?? '';
      let blockName = '';
      if (g.row !== undefined) {
        const gv = gkLine(cell(c('支出先-グループ')));
        const mm = /^([A-Za-z])\s*\.?\s*(.*)$/u.exec(gv);
        if (mm?.[1]) { block = mm[1]; blockName = (mm[2] ?? '').trim(); }
        else if (gv !== '') bad('5-1', '支出先ブロック番号', c('支出先-グループ'), 'グループが英字で始まらない');
      }
      const payee = gkLine(cell(c('支出先-支出先')));
      const amountYen = get('5-1', '金額', c('支出先-支出額'), millionToYen);
      const corp = get('5-1', '法人番号', c('支出先-法人番号'), corpNumber);
      const summary = gkText(cell(c('支出先-業務概要')));
      if (payee === '' && amountYen === '' && corp === '' && summary === '') continue;
      // 名前の無い支出先は消さずに残し、金額があるものは記録する（2015 年度版の 11 位以下などに、円で書いたらしい大きな数がある）
      if (payee === '' && amountYen !== '' && amountYen !== '0') {
        bad('5-1', '支出先名', c('支出先-支出先'), '支出先名が無いのに金額がある');
        sumAdd(stats.sums, `5-1:金額（支出先名なし）`, amountYen);
      }
      const rateCol = c('支出先-落札率');
      const rate = rateCol ? bidRate(cell(rateCol), r.percentCols?.includes(rateCol.index) ?? false) : EMPTY;
      if (!rate.ok) bad('5-1', '落札率(%)', rateCol, rate.reason);
      if ('fraction' in rate && rate.fraction) stats.bidRateFractions++;
      tables['5-1'].push({
        ...common(), 支出先ブロック番号: block, 支出先ブロック名: blockName, 支出先名: payee, 法人番号: corp, 支出先の合計支出額: amountYen, 契約概要: summary, 金額: amountYen,
        契約方式等: gkLine(cell(c('支出先-契約方式等'))), 入札者数: get('5-1', '入札者数', c('支出先-入札者数'), bidders),
        // 2014・2015 年度版は契約方式の列が無く、入札者数の列に「随意契約」「企画競争」などが書かれていることが多い。整数でなければ元の文字を残す
        '旧DB:入札者数': bidders(cell(c('支出先-入札者数'))).ok ? '' : gkLine(cell(c('支出先-入札者数'))), '落札率(%)': rate.ok ? rate.value : '',
        '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(支出額10億円以上)': gkText(cell(c('支出先-一者応札理由'))),
        '旧DB:シート行': sheetRow, '旧DB:順位': g.rank !== undefined ? String(g.rank) : gkLine(cell(c('支出先-番号'))), '旧DB:落札率': gkLine(cell(rateCol)),
      });
      sumAdd(stats.sums, `5-1:金額`, amountYen);
    }

    // 5-3 費目・使途（ブロックで最大の支出先の分。どの支出先かの名前は旧 DB に無い）
    for (const b of himokuBlocks) {
      let sum = 0n;
      let any = false;
      const byRow = ix.himoku.get(b) ?? new Map<number, Map<GkField, GkColumn>>();
      for (const k of [...byRow.keys()].sort((x, y) => x - y)) {
        const m = byRow.get(k) ?? new Map<GkField, GkColumn>();
        const himoku = gkLine(cell(m.get('費目使途-費目')));
        const shito = gkText(cell(m.get('費目使途-使途')));
        const yen = get('5-3', '金額', m.get('費目使途-金額'), millionToYen);
        if (himoku === '' && shito === '' && yen === '') continue;
        if (yen !== '') { sum += BigInt(yen); any = true; }
        tables['5-3'].push({ ...common(), 支出先ブロック番号: b, 支出先名: '', 法人番号: '', 契約概要: '', 費目: himoku, 使途: shito, 金額: yen, '旧DB:シート行': sheetRow, '旧DB:費目・使途の行': String(k) });
        sumAdd(stats.sums, `5-3:金額`, yen);
      }
      const tot = millionToYen(cell(ix.himokuTotal.get(b)));
      if (tot.ok && tot.value !== '' && any) {
        const d = BigInt(tot.value) - sum;
        if (d > 1000n || d < -1000n) stats.himokuTotalMismatch++;
      }
    }

    // 5-4 国庫債務負担行為等による契約先上位 10 者
    for (const k of [...ix.kokko.keys()].sort((a, b) => a - b)) {
      const m = ix.kokko.get(k) ?? new Map<GkField, GkColumn>();
      const c = (f: GkField): GkColumn | undefined => m.get(f);
      const payee = gkLine(cell(c('国庫-契約先')));
      const yen = get('5-4', '契約額(国庫債務負担行為等による契約)', c('国庫-契約額'), millionToYen);
      const corp = get('5-4', '契約先の法人番号(国庫債務負担行為等による契約)', c('国庫-法人番号'), corpNumber);
      const summary = gkText(cell(c('国庫-業務概要')));
      if (payee === '' && yen === '' && corp === '' && summary === '') continue;
      if (payee === '' && yen !== '' && yen !== '0') {
        bad('5-4', '契約先名(国庫債務負担行為等による契約)', c('国庫-契約先'), '契約先名が無いのに金額がある');
        sumAdd(stats.sums, `5-4:契約額（契約先名なし）`, yen);
      }
      const rateCol = c('国庫-落札率');
      const rate = rateCol ? bidRate(cell(rateCol), r.percentCols?.includes(rateCol.index) ?? false) : EMPTY;
      if (!rate.ok) bad('5-4', '落札率(%)(国庫債務負担行為等による契約)', rateCol, rate.reason);
      if ('fraction' in rate && rate.fraction) stats.bidRateFractions++;
      tables['5-4'].push({
        ...common(), '支出先ブロック(国庫債務負担行為等による契約)': gkLine(cell(c('国庫-ブロック名'))), '契約先名(国庫債務負担行為等による契約)': payee,
        '契約先の法人番号(国庫債務負担行為等による契約)': corp, '契約概要(契約名)(国庫債務負担行為等による契約)': summary, '契約額(国庫債務負担行為等による契約)': yen,
        '契約方式等(国庫債務負担行為等による契約)': gkLine(cell(c('国庫-契約方式等'))),
        '入札者数(応募者数)(国庫債務負担行為等による契約)': get('5-4', '入札者数(応募者数)(国庫債務負担行為等による契約)', c('国庫-入札者数'), bidders),
        '落札率(%)(国庫債務負担行為等による契約)': rate.ok ? rate.value : '',
        '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)(国庫債務負担行為等による契約)': gkText(cell(c('国庫-一者応札理由'))),
        '旧DB:シート行': sheetRow, '旧DB:順位': String(k), '旧DB:落札率': gkLine(cell(rateCol)),
        '旧DB:入札者数': bidders(cell(c('国庫-入札者数'))).ok ? '' : gkLine(cell(c('国庫-入札者数'))),
      });
      sumAdd(stats.sums, `5-4:契約額`, yen);
    }
  }
  for (const k of GK_TABLE_KEYS) stats.rows[k] = tables[k].length;
  const missing = [...fixOf.values()].flat().filter(f => !fixUsed.has(f));
  if (missing.length > 0) throw new Error(`補正一覧の行で、直す値が事業シートに無い: ${Y} ${missing.map(f => `${f.sheetRow}${f.year === undefined ? '' : ` ${f.year}`}${f.column === undefined ? '' : ` ${f.column}`}`).join('、')}`);
  stats.corrected = new Set([...fixUsed].map(f => f.sheetRow)).size;
  return { year: Y, tables, anomalies, stats };
}
