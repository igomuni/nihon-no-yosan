/**
 * 行革事務局「主要事項のデータベース」（行政事業レビューシートの Excel、2014〜2023 年度）の見出しを読む。仕様: docs/guides/gyoukaku.md
 *
 * 事業シートは 1 行 = 1 事業、見出し 1 行。同じ項目が年度・ブロック・順位・行の数だけ並ぶので、
 * 見出しから「何の項目か（field）」と添字（年度・ブロック・順位・行）を取り出す。RS の CSV に移す項目だけを見て、ほかは null にする。
 *
 * 見出しのゆれ（年度ごとに違う）:
 * - 年度は「25年度」「平成29年度」「2021年度」「令和5年度」。元号のない 2 桁は、11 以上を平成、10 以下を令和とみなす（2020 年度版の「2年度」「3年度要求」）
 * - 2021 年度版から、同じ見出しの 2 つ目以降に「-01」「-02」… が付く（Excel が大文字・小文字を区別せずに重複を数えた番号で、行番号ではない）。取り除き、出てきた順に数え直す
 * - 2014 年度版の支出先は「グループ」と行（470 行。見出しの行番号は途中でずれるので、列の並びで数える）。2015 年度版からは「A.支払先-1-支出先」のようにブロック（A〜Z、a〜v）と順位
 * - 全角・半角、改行、「グル-プ」の誤記
 */

/** 見出しの表示ゆれだけを直す（意味は変えない）。丸数字は NFKC で数字になるので「〔n〕」に退避する */
export function prepHeader(h: string): string {
  let t = h.replace(/[\r\n]/gu, '');
  t = [...t].map(c => {
    const cp = c.codePointAt(0) ?? 0;
    return cp >= 0x2460 && cp <= 0x2473 ? `〔${cp - 0x2460 + 1}〕` : c;
  }).join('');
  t = t.normalize('NFKC').replace(/グル-プ/gu, 'グループ');
  t = t.replace(/[ \u3000]+/gu, ' ').trim();
  return t.replace(/ -/gu, '-').replace(/- /gu, '-');
}

/** 和暦・西暦の年を西暦にする。元号がなければ 11 以上を平成、10 以下を令和とみなす */
export function eraYear(era: string | undefined, n: string): number {
  const v = n === '元' ? 1 : Number(n);
  if (n !== '元' && v >= 1000) return v;
  const e = era ?? (n === '元' ? '令和' : undefined);
  if (e === '平成') return 1988 + v;
  if (e === '令和') return 2018 + v;
  return v >= 11 ? 1988 + v : 2018 + v;
}

const YEAR_PAIR = /(平成|令和)?(\d{1,4}|元)・(\d{1,4})年度予算内訳/u;
const REQUEST = /予算額・執行額.*?((?:平成|令和)?(?:\d{1,4}|元))年度要求/u;

/** RS の CSV に移す項目 */
export type GkField =
  // 基本情報（1 列）
  | '府省庁' | '府省庁ORDER' | '事業番号' | '事業名' | '担当部局庁' | '担当課室' | '作成責任者'
  | '事業開始・終了(予定)年度' | '事業開始年度' | '事業終了(予定)年度' | '会計区分' | '主要政策・施策' | '主要経費'
  | '事業の目的' | '現状・課題' | '事業概要' | '事業概要URL' | '実施方法'
  // 予算額・執行額（年度ごと。要求は翌年度）
  | '当初予算' | '補正予算' | '補正予算内訳' | '前年度から繰越し' | '翌年度へ繰越し' | '予備費等' | '計' | '執行額' | '執行率' | '当初予算+補正予算に対する執行額の割合'
  | '要求-当初予算' | '要求-前年度から繰越し' | '要求-計'
  // 予算内訳（行ごと）
  | '内訳-項' | '内訳-目' | '内訳-項・目' | '内訳-その他' | '内訳-当初予算' | '内訳-要求' | '内訳-計-当初予算' | '内訳-計-要求' | '内訳-主な増減理由'
  // 費目・使途（ブロックと行ごと）
  | '費目使途-費目' | '費目使途-使途' | '費目使途-金額' | '費目使途-計'
  // 支出先上位10者（ブロックと順位ごと。2014 は行ごと）
  | '支出先-グループ' | '支出先-番号' | '支出先-支出先' | '支出先-法人番号' | '支出先-業務概要' | '支出先-支出額' | '支出先-契約方式等'
  | '支出先-入札者数' | '支出先-落札率' | '支出先-一者応札理由'
  // 国庫債務負担行為等による契約先上位10者（順位ごと）
  | '国庫-ブロック名' | '国庫-契約先' | '国庫-法人番号' | '国庫-業務概要' | '国庫-契約額' | '国庫-契約方式等' | '国庫-入札者数' | '国庫-落札率' | '国庫-一者応札理由'
  // 関連する過去のレビューシートの事業番号（前年度の版のシートの番号だけ。年度ごとに並ぶうち、版の年度の前年度の列）
  | '前年度の事業番号';

export interface GkColumn {
  /** 0 始まりの列位置 */
  index: number;
  raw: string;
  field: GkField;
  /** 予算額・執行額の年度、予算内訳の当初・要求の年度 */
  year?: number;
  /** 補正予算内訳の「第 n 次」 */
  hosei?: number;
  /** 支出先・費目使途のブロック（A〜Z、a〜v。大文字と小文字は別のブロック） */
  block?: string;
  /** 支出先・国庫債務の順位（1〜） */
  rank?: number;
  /** 予算内訳・費目使途の行、2014 年度版の支出先の行（1〜） */
  row?: number;
  /** 事業番号の何番目の部分か（1〜）。前年度の事業番号では、0 = 所管府省名、1〜3 = 事業番号の部分、無し = 1 つのセルに書く様式 */
  part?: number;
  /** 前年度の事業番号の何番目の欄か（1〜。同じ見出しが並ぶ順） */
  slot?: number;
}

export interface GkHeaderInfo {
  /** 版の年度（「◯年度要求」の前年度） */
  base: number;
  columns: GkColumn[];
  /** 使わない列の数 */
  ignored: number;
}

const SINGLE: Record<string, GkField> = {
  '府省庁': '府省庁', '府省': '府省庁', '府省庁ORDER': '府省庁ORDER', '事業番号': '事業番号', '事業名': '事業名',
  '担当部局庁': '担当部局庁', '担当課室': '担当課室', '作成責任者': '作成責任者',
  '事業開始・終了(予定)年度': '事業開始・終了(予定)年度', '事業開始年度': '事業開始年度', '事業終了(予定)年度': '事業終了(予定)年度',
  '会計区分': '会計区分', '主要施策': '主要政策・施策', '主要政策・施策': '主要政策・施策', '主要経費': '主要経費',
  '事業の目的(目指す姿を簡潔に。3行程度以内)': '事業の目的', '事業の目的': '事業の目的',
  '現状・課題(5行程度以内)': '現状・課題',
  '事業概要(5行程度以内。別添可)': '事業概要', '事業概要': '事業概要', '事業概要URL': '事業概要URL', '実施方法': '実施方法',
};

const BUDGET: Record<string, GkField> = {
  '当初予算': '当初予算', '補正予算': '補正予算', '前年度から繰越し': '前年度から繰越し', '翌年度へ繰越し': '翌年度へ繰越し',
  '予備費等': '予備費等', '計': '計', '執行額': '執行額', '執行率(%)': '執行率',
  '当初予算+補正予算に対する執行額の割合(%)': '当初予算+補正予算に対する執行額の割合',
};

const SPEND: Record<string, GkField> = {
  '支出先': '支出先-支出先', '法人番号': '支出先-法人番号', '業務概要': '支出先-業務概要', '支出額(百万円)': '支出先-支出額',
  '契約方式': '支出先-契約方式等', '契約方式等': '支出先-契約方式等', '入札者数': '支出先-入札者数', '入札者数(応募者数)': '支出先-入札者数',
  '落札率': '支出先-落札率', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(支出額10億円以上)': '支出先-一者応札理由',
  '番号': '支出先-番号',
};

const KOKKO: Record<string, GkField> = {
  'ブロック名': '国庫-ブロック名', '契約先': '国庫-契約先', '法人番号': '国庫-法人番号', '業務概要': '国庫-業務概要', '契約額(百万円)': '国庫-契約額',
  '契約方式': '国庫-契約方式等', '契約方式等': '国庫-契約方式等', '入札者数(応募者数)': '国庫-入札者数', '入札者数': '国庫-入札者数', '落札率': '国庫-落札率',
  '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)': '国庫-一者応札理由',
};

const HIMOKU: Record<string, GkField> = { 費目: '費目使途-費目', 使途: '費目使途-使途', '金額(百万円)': '費目使途-金額', 計: '費目使途-計' };

/** 移さないと決めた列（見出しが変わったときに気づけるよう、ここに無い「予算額」「予算内訳」「費目・使途」「支出先」「国庫債務」の列は止まる） */
const KNOWN_IGNORED = new Set(['支出先上位10者リスト-チェック欄']);

/** 見出しの並びを読む。移す項目のうち、読み方の分からない見出しがあれば止まる */
export function readGkHeaders(headers: readonly string[]): GkHeaderInfo {
  const preps = headers.map(prepHeader);
  let request: number | undefined;
  for (const p of preps) {
    const m = REQUEST.exec(p);
    if (m?.[1]) {
      const mm = /(平成|令和)?(\d{1,4}|元)/u.exec(m[1]);
      if (mm?.[2]) { request = eraYear(mm[1], mm[2]); break; }
    }
  }
  if (request === undefined) throw new Error('「◯年度要求」の見出しが無く、版の年度が分からない');
  const base = request - 1;
  const newStyle = base >= 2021;
  const seen = new Map<string, number>();
  const columns: GkColumn[] = [];
  let ignored = 0;
  /** 2014 年度版の支出先: 直前の「グループ-{行}」の行 */
  let group2014Row: number | undefined;
  preps.forEach((p0, index) => {
    const raw = headers[index] ?? '';
    let p = p0;
    if (newStyle) p = p.replace(/-\d{2}$/u, '');
    const k = (seen.get(p) ?? 0) + 1;
    seen.set(p, k);
    const col = classify(p, k);
    if (col === 'ignore') { ignored++; return; }
    const c: GkColumn = { index, raw, ...col };
    // 2014 年度版の支出先は、見出しの行番号が当てにならない（「141」が 2 回あり、後ろが 1 つずつずれる。行番号の抜けた「グループ-番号」もある）。
    // 「グループ-{行}」の列から次の「グループ」の列の手前までを 1 行とし、行は列の並び順で数える
    if (c.field === '支出先-グループ') c.row = group2014Row = (group2014Row ?? 0) + 1;
    else if (c.field.startsWith('支出先-') && c.block === undefined) {
      if (group2014Row === undefined) throw new Error(`支出先の行が分からない見出し: ${raw}`);
      c.row = group2014Row;
    }
    columns.push(c);
  });
  checkUnique(columns);
  return { base, columns, ignored };

  function classify(p: string, k: number): Omit<GkColumn, 'index' | 'raw'> | 'ignore' {
    const single = SINGLE[p];
    if (single) return { field: single };
    if (KNOWN_IGNORED.has(p)) return 'ignore';
    if (/^事業番号-\d$/u.test(p)) return { field: '事業番号', part: Number(p.slice(-1)) };
    if (p.startsWith('関連する過去のレビューシートの事業番号-')) return related(p, k);
    if (p.startsWith('予算額・執行額(単位:百万円)-')) return budget(p);
    if (YEAR_PAIR.test(p)) return breakdown(p.replace(YEAR_PAIR, '予算内訳').replace(/^予算内訳\(単位:百万円\)-/u, ''), k);
    if (p.startsWith('費目・使途(')) {
      const m = /-([A-Za-z])\.支払先-(費目|使途|金額\(百万円\)|計)$/u.exec(p);
      if (!m?.[1] || !m[2]) throw new Error(`費目・使途の見出しが読めない: ${p}`);
      const f = HIMOKU[m[2]];
      if (!f) throw new Error(`費目・使途の見出しが読めない: ${p}`);
      return f === '費目使途-計' ? { field: f, block: m[1] } : { field: f, block: m[1], row: k };
    }
    if (p.startsWith('支出先上位10者リスト-')) {
      const m = /^支出先上位10者リスト-([A-Za-z])\.支払先-(\d+)-(.+)$/u.exec(p);
      if (m?.[1] && m[2] && m[3]) {
        const f = SPEND[m[3]];
        if (!f || f === '支出先-番号') throw new Error(`支出先の見出しが読めない: ${p}`);
        return { field: f, block: m[1], rank: Number(m[2]) };
      }
      const g = /^支出先上位10者リスト-グループ-(\d+)$/u.exec(p);
      if (g?.[1]) return { field: '支出先-グループ', row: Number(g[1]) };
      const h = /^支出先上位10者リスト-グループ-([^-]+?)(?:-(\d+))?$/u.exec(p);
      if (h?.[1]) {
        const f = SPEND[h[1]];
        if (!f) throw new Error(`支出先（2014 年度版）の見出しが読めない: ${p}`);
        return h[2] ? { field: f, row: Number(h[2]) } : { field: f };
      }
      throw new Error(`支出先の見出しが読めない: ${p}`);
    }
    if (p.startsWith('国庫債務負担行為等による契約先上位10者リスト-')) {
      const m = /^国庫債務負担行為等による契約先上位10者リスト-(\d+)-(.+)$/u.exec(p);
      const f = m?.[2] ? KOKKO[m[2]] : undefined;
      if (!m?.[1] || !f) throw new Error(`国庫債務負担行為等の見出しが読めない: ${p}`);
      return { field: f, rank: Number(m[1]) };
    }
    return 'ignore';
  }

  /**
   * 関連する過去のレビューシートの事業番号。版の年度の前年度の列だけを読む（前の版の、同じ事業のシートの番号）。
   * 2015〜2017 年度版と、2018〜2020 年度版の古い年度は 1 つのセルに書く様式。2018 年度版からの前年度は「所管府省名」「事業番号-1〜3」の欄が並ぶ（欄の順は、同じ見出しの何番目か）。
   * 2023 年度版の「年度」の欄（どの年度の番号か）は、見出しの年度と同じなので読まない
   */
  function related(p: string, k: number): Omit<GkColumn, 'index' | 'raw'> | 'ignore' {
    const m = /^関連する過去のレビューシートの事業番号-(平成|令和)?(\d{1,4}|元)年度(?:-(所管府省名|事業番号-([123])|年度))?$/u.exec(p);
    if (!m?.[2]) throw new Error(`関連する過去のレビューシートの事業番号の見出しが読めない: ${p}`);
    if (eraYear(m[1], m[2]) !== base - 1 || m[3] === '年度') return 'ignore';
    if (m[3] === undefined) return { field: '前年度の事業番号', slot: k };
    return { field: '前年度の事業番号', slot: k, part: m[3] === '所管府省名' ? 0 : Number(m[4]) };
  }

  function budget(p: string): Omit<GkColumn, 'index' | 'raw'> {
    // 2014: 予算の状況-当初予算-26年度 / 2015〜: 2023年度-予算の状況-当初予算 / 要求: 27年度要求
    const parts = p.split('-').slice(1).filter(s => s !== '予算の状況');
    let year: number | undefined;
    let request = false;
    const rest: string[] = [];
    for (const s of parts) {
      const m = /^(平成|令和)?(\d{1,4}|元)年度(要求)?$/u.exec(s);
      if (m?.[2] && year === undefined) { year = eraYear(m[1], m[2]); request = m[3] !== undefined; continue; }
      rest.push(s);
    }
    const item = rest.join('-');
    if (year === undefined) throw new Error(`予算額・執行額の見出しに年度が無い: ${p}`);
    const h = /^(?:(?:平成|令和)?(?:\d{1,4}|元)年度)?第(\d)次補正予算\(内\)$/u.exec(item);
    if (h?.[1] && !request) return { field: '補正予算内訳', year, hosei: Number(h[1]) };
    if (request) {
      const f = ({ 当初予算: '要求-当初予算', 前年度から繰越し: '要求-前年度から繰越し', 計: '要求-計' } as const)[item as '計'];
      if (!f) throw new Error(`予算額・執行額（要求）の見出しが読めない: ${p}`);
      return { field: f, year };
    }
    const f = BUDGET[item];
    if (!f) throw new Error(`予算額・執行額の見出しが読めない: ${p}`);
    return { field: f, year };
  }

  function breakdown(rest0: string, k: number): Omit<GkColumn, 'index' | 'raw'> {
    // 2023 年度版は「歳出予算項・目-」の下に、項・目・当初予算・要求・その他が並ぶ
    const rest = rest0 === '歳出予算項・目' ? rest0 : rest0.replace(/^歳出予算項・目-/u, '');
    if (rest === '歳出予算目' || rest === '費目' || rest === '(目)') return { field: '内訳-目', row: k };
    if (rest === '(項)') return { field: '内訳-項', row: k };
    if (rest === '歳出予算項・目') return { field: '内訳-項・目', row: k };
    if (rest === 'その他') return { field: '内訳-その他' };
    if (rest === '主な増減理由' || rest === '主な増減理由(・要望枠要求額・予備費)') return { field: '内訳-主な増減理由' };
    const m = /^(計-)?(?:(平成|令和)?(\d{1,4}|元))年度(当初予算|要求)$/u.exec(rest);
    if (m?.[3] && m[4]) {
      const year = eraYear(m[2], m[3]);
      if (m[1]) return { field: m[4] === '要求' ? '内訳-計-要求' : '内訳-計-当初予算', year };
      return { field: m[4] === '要求' ? '内訳-要求' : '内訳-当初予算', year, row: k };
    }
    throw new Error(`予算内訳の見出しが読めない: ${rest0}`);
  }
}

/** 同じ項目・添字の列が 2 つあれば止まる（見出しの読み違い） */
function checkUnique(columns: GkColumn[]): void {
  const keys = new Set<string>();
  for (const c of columns) {
    const key = [c.field, c.year, c.hosei, c.block, c.rank, c.row, c.part, c.slot].join('|');
    if (keys.has(key)) throw new Error(`同じ項目の列が 2 つある: ${c.raw}（${key}）`);
    keys.add(key);
  }
}
