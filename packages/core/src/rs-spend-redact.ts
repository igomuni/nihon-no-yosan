/**
 * RS の支出先の CSV（5-1・5-2・5-3・5-4）で、個人名の可能性がある名前を伏せる。仕様: docs/guides/rs-spend.md
 *
 * - 法人番号が空、または 9 だけの行の支出先名は、出してよいと言えるもの（団体・自治体・公開元が匿名にした名前・集計や費目。`payee-name.ts`）だけ残し、ほかは置き換える。
 * - 組織名のうしろに人の名前が付くもの（「〇〇協会 会長 姓名」）は、人の名前の部分だけ置き換える（法人番号のある行も）。
 * - 自由記述の列は、伏せた名前のうち、人の名前の形をしたものか、6 字以上のものだけを探して置き換える（3 字以上で、出現が 20 回未満のもの）。
 * - 法人番号がない行の所在地は、置き換える。
 * - 規則では見つからない名前は、読んで見つけた場所の一覧（`datasets/payee-names/masked-places.csv`。名前は持たず、伏せたあとの文を持つ）に当たるセルを、伏せたあとの文にする。
 * - 伏せたあとの表をもう一度通しても、変わらない（伏せ残しが無いかの照合に使う。`migrate/release-rs-spend.ts`）。
 */
import type { Rec } from './csv.ts';
import { judgePayeeName, isSearchablePerson, payeeCore, type MaskedPlace, type PayeeJudgement, type PayeeNameLists } from './payee-name.ts';

/** 置き換えた箇所に入れる文字 */
export const REDACT_MARK = '非表示（個人名の可能性あり）';

export type SpendKey = '5-1' | '5-2' | '5-3' | '5-4';
export const SPEND_KEYS: readonly SpendKey[] = ['5-1', '5-2', '5-3', '5-4'];

/** 支出先名・法人番号・所在地の列（5-2 は名前の列がない） */
const NAME_COLS: Partial<Record<SpendKey, { name: string; corp: string; addr: string[] }>> = {
  '5-1': { name: '支出先名', corp: '法人番号', addr: ['所在地'] },
  '5-3': { name: '支出先名', corp: '法人番号', addr: [] },
  '5-4': { name: '契約先名(国庫債務負担行為等による契約)', corp: '契約先の法人番号(国庫債務負担行為等による契約)', addr: ['契約先の所在地(国庫債務負担行為等による契約)'] },
};

/** 名前が書かれうる自由記述の列 */
const FREE_COLS: Record<SpendKey, string[]> = {
  '5-1': ['支出先ブロック名', '事業を行う上での役割', '契約概要', '具体的な契約方式等', 'その他の契約', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(支出額10億円以上)', 'その他支出先'],
  '5-2': ['支出元の支出先ブロック名', '支出先の支出先ブロック名', '資金の流れの補足情報', '国自らが支出する間接経費の項目'],
  '5-3': ['契約概要', '費目', '使途'],
  '5-4': ['契約概要(契約名)(国庫債務負担行為等による契約)', 'その他の契約', 'その他の契約(国庫債務負担行為等による契約)', '具体的な契約方式等(国庫債務負担行為等による契約)', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)(国庫債務負担行為等による契約)', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)/落札率が非公開の理由(国庫債務負担行為等による契約)'],
};

/**
 * 版によって、列があったり無かったりするもの（`FREE_COLS` の中。ほかの列が表に無いときは、止まる）。
 * 5-4 の「その他の契約」と「理由及び改善策（契約額10億円以上）」は 2025 年度版（2026-11-27 の更新より前）だけ、「…／落札率が非公開の理由」は 2026 年度版だけ。
 */
const OPTIONAL_FREE_COLS: ReadonlySet<string> = new Set([
  'その他の契約',
  '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)(国庫債務負担行為等による契約)',
  '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)/落札率が非公開の理由(国庫債務負担行為等による契約)',
]);

/**
 * 名前を伏せる列（支出先名・法人番号・所在地・自由記述の列）が、表の見出しに全部あるか確かめる。無ければ止まる。
 * 列の名前が変わると、その列の名前が伏せられずに残るので、黙って飛ばさない（`redactSpend` は、列が無いと飛ばす）。見出しは NFKC にしたもの。
 */
export function assertSpendColumns(key: SpendKey, header: readonly string[]): void {
  const n = NAME_COLS[key];
  const cols = [...FREE_COLS[key], ...(n ? [n.name, n.corp, ...n.addr] : [])];
  const missing = cols.filter(c => !header.includes(c) && !OPTIONAL_FREE_COLS.has(c));
  if (missing.length > 0) throw new Error(`${key} に、名前を伏せる列が無い（列の名前が変わった可能性）: ${missing.join('、')}`);
}

/** 自由記述の列に 20 回以上出る名前は、「ほか」「旅費」のような一般の語とみなして、自由記述の置き換えに使わない */
export const GENERIC_FREQUENCY = 20;
/** 自由記述の置き換えに使う名前の最小の長さ */
export const FREE_MIN_LENGTH = 3;

/** 法人番号がない（空、または 9 だけ） */
export function hasNoCorpNumber(corp: string | undefined): boolean {
  const t = (corp ?? '').trim();
  return t === '' || /^9+$/.test(t);
}

/** 伏せる名前として認める形（漢字・かなの 1〜6 字か「姓 名」、カタカナの読み、英字の名前）。場所の一覧が、関係のないセルに当たらないようにする */
const PLACE_PERSON = String.raw`(?:[ァ-ヴー]{2,12}|[\p{Script=Han}々ヶぁ-んァ-ヴー]{1,6}(?:\s+[\p{Script=Han}々ヶぁ-んァ-ヴー]{1,4})?|[A-Za-z.'-]+(?: [A-Za-z.'-]+){0,3})`;
/** 組織名のすぐうしろに続いて終わるとき（「株式会社〇〇姓 名」）と、自由記述のセルの全部が名前のときの形。「株式会社〇〇東京支店」「人件費等」に当たらないように、空白のあるものだけ */
const PLACE_PERSON_SPACED = String.raw`[\p{Script=Han}々ヶ]{1,4}\s+[\p{Script=Han}々ヶぁ-んァ-ヴー]{1,4}`;

/** 場所の一覧から、セルの値を伏せたあとの文にする関数を作る（当たらなければ、そのまま）。伏せたあとの文を渡しても、変わらない */
export function placeMasker(places: readonly MaskedPlace[]): (column: MaskedPlace['column'], corp: string | undefined, value: string) => string {
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const compiled = places.map(p => {
    const parts = p.masked.split(REDACT_MARK);
    if (parts.length < 2) throw new Error(`伏せる所の無い文が、場所の一覧にある: ${p.masked}`);
    // 前後の文が短いと、別のセルにも当たるので、法人番号で絞る
    if (parts.join('').length < 6 && !p.corp) throw new Error(`前後の文が短いので、法人番号が要る: ${p.masked}`);
    const glued = parts.length === 2 && parts[1] === '' && (parts[0] === '' ? p.column === '自由記述' : /[\p{L}ー]$/u.test(parts[0]!));
    return { ...p, head: parts[0]!, re: new RegExp(`^${parts.map(esc).join(`(?:${esc(REDACT_MARK)}|${glued ? PLACE_PERSON_SPACED : PLACE_PERSON})`)}$`, 'u') };
  });
  return (column, corp, value) => {
    for (const p of compiled) if (p.column === column && value.startsWith(p.head) && (!p.corp || p.corp === (corp ?? '').trim()) && p.re.test(value)) return p.masked;
    return value;
  };
}

export interface SpendRedactReport {
  marker: string;
  maskedDistinctNames: number;
  freeTextNamesExcludedAsGeneric: number;
  freeTextNamesUsed: number;
  /** 組織名のうしろの、人の名前の部分だけを伏せた名前の数 */
  partMaskedDistinctNames: number;
  /** 法人番号のある行に出る名前の数（`knownCorpNames` を渡したときは、それも含む）。法人番号のない行に出ても、団体の名前とみなす */
  corpNames: number;
  /** 渡された `knownCorpNames` の数（渡したときだけ） */
  knownCorpNames?: number;
  keptDistinctNamesWithoutCorpNumber: number;
  keptRowsWithoutCorpNumber: number;
  /** 場所の一覧（`maskedPlaces`）に当たって伏せたセルの数は placeCells */
  stat: Record<string, { rows: number; nameMaskedRows: number; namePartMaskedRows: number; addrMasked: number; freeCellsChanged: number; freeReplacements: number; placeCells: number }>;
}

export interface SpendRedaction {
  /** 5-1・5-2・5-3・5-4 の行を、伏せた行にする（元の行は変えない） */
  tables: Record<SpendKey, Rec[]>;
  report: SpendRedactReport;
  /** 法人番号がなく、置き換えずに残した名前と行数（多い順。確認用。一部だけ伏せたものは、伏せたあとの形） */
  keptNames: [string, number][];
}

export interface SpendRedactOptions {
  /** 市区町村の名前と、読んで個人名でないと確かめた名前（`datasets/payee-names/`）。渡し忘れると伏せすぎるので、必ず渡す */
  lists: PayeeNameLists;
  /**
   * 法人番号のある行に出る名前に足す、外から分かっている法人の名前。法人番号の列が無い・空の版（行革事務局の 2014・2015 年度版など）で、
   * ほかの版で法人番号の付いていた名前を残すために使う。RS の支出先のデータセットでは使わない
   */
  knownCorpNames?: ReadonlySet<string>;
}

/** 自由記述で探すときの形（空白を詰めたもの。「姓 名」と「姓名」を同じに扱う） */
const freeKey = (s: string): string => s.replace(/\s+/gu, '');

/** 4 つの表を読み、伏せる名前を決めて、伏せた表を返す */
export function redactSpend(input: Record<SpendKey, readonly Rec[]>, options: SpendRedactOptions): SpendRedaction {
  const trim = (s: string | undefined): string => (s ?? '').trim();
  const NAME_KEYS = ['5-1', '5-3', '5-4'] as const;

  const corpNames = new Set<string>(options.knownCorpNames ?? []);
  for (const k of NAME_KEYS) {
    const c = NAME_COLS[k]!;
    for (const r of input[k]) {
      const n = trim(r[c.name]);
      if (n && !hasNoCorpNumber(r[c.corp])) corpNames.add(n);
    }
  }
  const ministries = new Set<string>();
  for (const k of SPEND_KEYS) for (const r of input[k]) if (r['府省庁']) ministries.add(trim(r['府省庁']));

  const cache = new Map<string, PayeeJudgement>();
  const judge = (n: string, hasCorp: boolean): PayeeJudgement => {
    if (n.includes(REDACT_MARK)) return { action: 'keep', persons: [] };
    const key = `${hasCorp ? 1 : 0}${n}`;
    let j = cache.get(key);
    if (!j) cache.set(key, (j = judgePayeeName(n, options.lists, corpNames.has(n) || ministries.has(n), hasCorp)));
    return j;
  };
  const maskParts = (n: string, j: PayeeJudgement): string => {
    let out = '';
    let at = 0;
    for (const p of j.persons) {
      out += n.slice(at, p.index) + REDACT_MARK;
      at = p.index + p.person.length;
    }
    return out + n.slice(at);
  };

  const masked = new Set<string>();
  const part = new Set<string>();
  const kept = new Map<string, number>();
  /** 自由記述で探す、人の名前 */
  const persons = new Map<string, string>();
  const addPerson = (s: string): void => {
    const key = freeKey(s);
    if ([...key].length >= FREE_MIN_LENGTH && !(persons.get(key) ?? '').includes(' ')) persons.set(key, s);
  };
  for (const k of NAME_KEYS) {
    const c = NAME_COLS[k]!;
    for (const r of input[k]) {
      const n = trim(r[c.name]);
      if (!n) continue;
      const noCorp = hasNoCorpNumber(r[c.corp]);
      const j = judge(n, !noCorp);
      if (j.action === 'mask') {
        if (!masked.has(n) && isSearchablePerson(n)) addPerson(payeeCore(n).replace(/(?:氏|様)$/u, ''));
        masked.add(n);
        continue;
      }
      if (j.action === 'part' && !part.has(n)) {
        part.add(n);
        for (const p of j.persons) addPerson(p.person.trim());
      }
      if (noCorp) {
        const shown = maskParts(n, j);
        kept.set(shown, (kept.get(shown) ?? 0) + 1);
      }
    }
  }

  // 自由記述で探す名前（長い順。出現が多い語は除く）。英字の名前は、語の途中では当てない（「AI」が「AIST」に当たらないように）
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = (s: string): string => {
    const body = s.split(/\s+/u).map(esc).join('\\s*');
    return `${/^[\p{Script=Latin}\p{N}]/u.test(s) ? '(?<![\\p{Script=Latin}\\p{N}])' : ''}${body}${/[\p{Script=Latin}\p{N}]$/u.test(s) ? '(?![\\p{Script=Latin}\\p{N}])' : ''}`;
  };
  const pattern = (keys: readonly string[]): RegExp | null => (keys.length > 0 ? new RegExp(keys.map(x => source(persons.get(x)!)).join('|'), 'gu') : null);
  const cand = [...persons.keys()].sort((a, b) => [...b].length - [...a].length || (a < b ? -1 : 1));
  const freq = new Map<string, number>();
  const pat0 = pattern(cand);
  if (pat0) {
    for (const k of SPEND_KEYS) {
      for (const r of input[k])
        for (const col of FREE_COLS[k]) for (const m of (r[col] ?? '').matchAll(pat0)) freq.set(freeKey(m[0]), (freq.get(freeKey(m[0])) ?? 0) + 1);
    }
  }
  const names = cand.filter(n => (freq.get(n) ?? 0) < GENERIC_FREQUENCY);
  const pat = pattern(names);

  const atPlace = placeMasker(options.lists.maskedPlaces);
  const stat: SpendRedactReport['stat'] = {};
  const tables = {} as Record<SpendKey, Rec[]>;
  for (const k of SPEND_KEYS) {
    const s = (stat[k] = { rows: 0, nameMaskedRows: 0, namePartMaskedRows: 0, addrMasked: 0, freeCellsChanged: 0, freeReplacements: 0, placeCells: 0 });
    const c = NAME_COLS[k];
    tables[k] = input[k].map(src => {
      const row: Rec = { ...src };
      s.rows++;
      if (c) {
        const n = trim(row[c.name]);
        const noCorp = hasNoCorpNumber(row[c.corp]);
        if (n) {
          const j = judge(n, !noCorp);
          if (j.action === 'mask') {
            row[c.name] = REDACT_MARK;
            s.nameMaskedRows++;
          } else if (j.action === 'part') {
            row[c.name] = maskParts(n, j);
            s.namePartMaskedRows++;
          }
        }
        if (noCorp)
          for (const a of c.addr)
            if (trim(row[a])) {
              row[a] = REDACT_MARK;
              s.addrMasked++;
            }
      }
      for (const col of FREE_COLS[k]) {
        const v = row[col] ?? '';
        if (!v || !pat) continue;
        let n = 0;
        const nv = v.replace(pat, () => (n++, REDACT_MARK));
        if (n > 0) {
          row[col] = nv;
          s.freeCellsChanged++;
          s.freeReplacements += n;
        }
      }
      // 規則で伏せたあとに、場所の一覧に当てる
      const corp = c ? row[c.corp] : '';
      const place = (column: MaskedPlace['column'], col: string): void => {
        const v = row[col] ?? '';
        const nv = v ? atPlace(column, corp, v) : v;
        if (nv === v) return;
        row[col] = nv;
        s.placeCells++;
      };
      if (c) {
        place('支出先名', c.name);
        for (const a of c.addr) place('所在地', a);
      }
      for (const col of FREE_COLS[k]) place('自由記述', col);
      return row;
    });
  }
  const keptNames = [...kept].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return {
    tables,
    keptNames,
    report: {
      marker: REDACT_MARK,
      maskedDistinctNames: masked.size,
      partMaskedDistinctNames: part.size,
      freeTextNamesExcludedAsGeneric: cand.length - names.length,
      freeTextNamesUsed: names.length,
      corpNames: corpNames.size,
      ...(options.knownCorpNames ? { knownCorpNames: options.knownCorpNames.size } : {}),
      keptDistinctNamesWithoutCorpNumber: kept.size,
      keptRowsWithoutCorpNumber: [...kept.values()].reduce((a, b) => a + b, 0),
      stat,
    },
  };
}
