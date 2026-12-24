/**
 * デジタル庁「特定移行支援システム一覧」のシートを、団体・業務・残る業務の行にする。仕様: docs/guides/local-gov-standardization.md
 *
 * 原本は 1 行 1 団体、21 の業務の列に「●」（期限までに標準準拠システムへ移れない業務）。
 * 決まった形と違うセルがあれば止まる（捨てない・直さない）。
 */

/** 業務番号 01〜21 の順の名前（2026 年 3 月末の版の見出し） */
export const STANDARD_SYSTEMS: readonly string[] = [
  '住民基本台帳',
  '印鑑登録',
  '戸籍',
  '戸籍の附票',
  '選挙人名簿管理',
  '個人住民税',
  '法人住民税',
  '固定資産税',
  '軽自動車税',
  '就学',
  '国民年金',
  '国民健康保険',
  '後期高齢者医療',
  '介護保険',
  '障害者福祉',
  '生活保護',
  '健康管理',
  '児童手当',
  '児童扶養手当',
  '子ども・子育て支援',
  '共通機能',
];

const KINDS: ReadonlySet<string> = new Set(['都道府県', '指定都市', '中核市', '特別区', '一般市', '町', '村']);

export interface LocalGov {
  /** 団体コード（検査数字つきの 6 桁） */
  code: string;
  prefecture: string;
  /** 都道府県を除いた名前。都道府県そのものは、その名前 */
  name: string;
  kind: string;
}

export interface SupportListRow extends LocalGov {
  /** 残る業務の番号（`01`〜`21`、昇順） */
  systems: string[];
}

/** 団体コードの 6 桁目（検査数字）が、前の 5 桁から計算した値と合うか */
export function isLocalGovCode(code: string): boolean {
  if (!/^\d{6}$/u.test(code)) return false;
  const sum = [6, 5, 4, 3, 2].reduce((s, w, i) => s + w * Number(code[i]), 0);
  return String((11 - (sum % 11)) % 10) === code[5];
}

/** 「北海道札幌市」を都道府県と団体の名前に分ける */
export function splitLocalGovName(full: string): { prefecture: string; name: string } {
  const m = /^(北海道|東京都|京都府|大阪府|.{2,3}?県)(.*)$/u.exec(full);
  if (!m) throw new Error(`都道府県が読めない: ${full}`);
  return { prefecture: m[1]!, name: m[2] || m[1]! };
}

/** 見出し「１．\n住民基本台帳」「01．住民基本台帳」を、番号と名前にする */
function readHeading(raw: string): { no: number; name: string } {
  const m = /^(\d+)\.(.+)$/u.exec(raw.normalize('NFKC').replace(/\s/gu, ''));
  if (!m) throw new Error(`業務の見出しが読めない: ${raw}`);
  return { no: Number(m[1]), name: m[2]! };
}

/** シートの行（セルの文字の配列）を読む。題名の行は、見出し（先頭の列が「団体コード」）まで読み飛ばす */
export function readSupportList(rows: readonly (readonly string[])[]): SupportListRow[] {
  const at = rows.findIndex(r => r[0] === '団体コード');
  if (at < 0) throw new Error('見出し（団体コード）の行がない');
  const headings = rows[at]!.slice(3).filter(h => h !== '');
  if (headings.length !== STANDARD_SYSTEMS.length) throw new Error(`業務の列が ${headings.length} ある（${STANDARD_SYSTEMS.length} のはず）`);
  headings.forEach((h, i) => {
    const { no, name } = readHeading(h);
    if (no !== i + 1 || name !== STANDARD_SYSTEMS[i]) throw new Error(`業務の見出しが違う: ${h}`);
  });
  const seen = new Set<string>();
  const out: SupportListRow[] = [];
  for (const cells of rows.slice(at + 1)) {
    if (cells.every(c => c === '')) continue;
    const [code = '', full = '', kind = '', ...marks] = cells;
    if (!isLocalGovCode(code)) throw new Error(`団体コードが違う: ${code} ${full}`);
    if (seen.has(code)) throw new Error(`団体コードが重なる: ${code} ${full}`);
    seen.add(code);
    if (!KINDS.has(kind)) throw new Error(`自治体区分が違う: ${full} ${kind}`);
    const systems: string[] = [];
    marks.forEach((m, i) => {
      if (m === '') return;
      if (m !== '●' || i >= STANDARD_SYSTEMS.length) throw new Error(`印が違う: ${full} ${m}`);
      systems.push(String(i + 1).padStart(2, '0'));
    });
    if (systems.length === 0) throw new Error(`印が 1 つもない: ${full}`);
    out.push({ code, ...splitLocalGovName(full), kind, systems });
  }
  return out;
}

/** 版ごとの一覧から、団体を 1 つにまとめる（コードの順）。同じコードで名前か区分が違えば止まる */
export function mergeLocalGovs(lists: readonly (readonly LocalGov[])[]): LocalGov[] {
  const out = new Map<string, LocalGov>();
  for (const { code, prefecture, name, kind } of lists.flat()) {
    const old = out.get(code);
    if (old && (old.prefecture !== prefecture || old.name !== name || old.kind !== kind)) throw new Error(`版で団体の名前か区分が違う: ${code}`);
    out.set(code, { code, prefecture, name, kind });
  }
  return [...out.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}
