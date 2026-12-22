/**
 * 行革事務局「主要事項のデータベース」（2014〜2023 年度版）の事業シートを、RS の CSV の形（1-2・2-1・2-2・5-1・5-3・5-4）にする。仕様: docs/guides/gyoukaku.md
 *
 * 使い方:
 *   入力の記録を作る: node packages/pipeline/src/gyoukaku/convert-cli.ts record <元ファイルのディレクトリ> datasets/gyoukaku-v0/inputs.json <取得日時>
 *   変換する:         node --max-old-space-size=6144 packages/pipeline/src/gyoukaku/convert-cli.ts build <元ファイルのディレクトリ> datasets/gyoukaku-v0/inputs.json <出力ディレクトリ> [年度,…]
 *   名前を伏せる:     node packages/pipeline/src/gyoukaku/convert-cli.ts redact <出力ディレクトリ> [年度,…]（build を全年度に済ませてから）
 *   manifest を作る:  node packages/pipeline/src/gyoukaku/convert-cli.ts manifest <出力ディレクトリ> datasets/terms.json datasets/gyoukaku-v0/manifest.json
 *
 * - 元ファイルが記録（名前・SHA-256・バイト数）と違えば止まる。見出しから読んだ版の年度が、ファイルの年度と違えば止まる
 * - 支出先の表（5-1・5-3・5-4）は、build では `work/{年度}/` に伏せる前のものを置く。redact が、RS の支出先のデータセットと同じ規則（`redactSpend`）で、
 *   個人名の可能性がある名前を版ごとに伏せて `{年度}/` に置く。法人番号の無い版（2014 年度版など）のために、全年度で法人番号の付いていた名前と、
 *   法人の種類の語（株式会社など）を含む名前を、法人の名前として渡す
 * - 出力: `{年度}/{表}_旧DB_{年度}_{名前}.csv`（UTF-8、BOM 付き、改行 LF）、`{年度}/anomalies.csv`（読めずに空にした値）、`summary.json`（件数・合計・伏せた数）
 * - manifest は、6 表の CSV（伏せたあと）だけを載せる。`anomalies.csv`（元のセルの文字をそのまま持つ）と `kept-names-without-corp-number.txt` は確認用で、載せない。
 *   `terms.json` で `gyoukaku.go.jp` が、本文を読んだ（`page-read`）PDL1.0 でなければ止まる
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { convertGk, GK_COLUMNS, type GkCorrection, type GkCorrectionUnit, GK_TABLE_KEYS, GK_TABLE_NAMES, hasNoCorpNumber, readGkHeaders, readRsCsv, redactSpend, renderCsv, type GkTableKey, type Rec, type SpendRedactReport } from '@nihon-no-yosan/core';
import { readPayeeNameLists } from '../payee-lists.ts';
import { GK_SOURCES, readGkSheet } from './sources.ts';

const [mode, rawDir, recordPath, ...rest] = process.argv.slice(2);
const usage = 'usage: convert-cli.ts record <rawDir> <inputs.json> <downloadedAt> | build <rawDir> <inputs.json> <outDir> [years] | redact <outDir> [years] | manifest <outDir> <terms.json> <manifest.json>';
if (!mode || !rawDir) throw new Error(usage);
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

type FileInfo = { sha256: string; bytes: number; rows: number };
const SPEND: readonly GkTableKey[] = ['5-1', '5-3', '5-4'];
const tableFile = (k: GkTableKey, year: number): string => `${k}_旧DB_${year}_${GK_TABLE_NAMES[k]}.csv`;
/** UTF-8（BOM 付き）、改行 LF */
function writeCsv(dir: string, name: string, header: readonly string[], body: readonly Rec[]): FileInfo {
  const buf = Buffer.from('\uFEFF' + renderCsv([...header], body.map(x => header.map(h => x[h] ?? ''))), 'utf8');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), buf);
  return { sha256: sha256(buf), bytes: buf.length, rows: body.length };
}
const readSummary = (outDir: string): Record<string, unknown> => {
  const p = path.join(outDir, 'summary.json');
  return (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {}) as Record<string, unknown>;
};
const writeSummary = (outDir: string, s: Record<string, unknown>): void => {
  const sorted = Object.fromEntries(Object.entries(s).sort(([a], [b]) => (a < b ? -1 : 1)));
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(sorted, null, 1) + '\n');
};
/** 法人の種類の語（NFKC にした形）。これを含む名前は個人名でない */
const ENTITY = /株式会社|有限会社|合同会社|合資会社|合名会社|社団法人|財団法人|独立行政法人|研究開発法人|大学法人|学校法人|社会福祉法人|医療法人|特定非営利活動法人|NPO法人|共同企業体|\((株|有|独|社|財|学|福|医|特非)\)/u;
function addKnown(known: Set<string>, name: string | undefined, corp: string | undefined): void {
  const n = (name ?? '').trim();
  if (!n) return;
  if (!hasNoCorpNumber(corp) || ENTITY.test(n)) known.add(n);
}

const UNITS: readonly GkCorrectionUnit[] = ['円', '千円', '兆円'];
/** 補正一覧を読む（列: 版・旧DB:シート行・府省庁・事業名・予算年度・列・書かれていた単位・理由。予算年度・列が空なら、行のすべての金額） */
function readCorrections(p: string): GkCorrection[] {
  if (!fs.existsSync(p)) throw new Error(`補正一覧が無い: ${p}`);
  return readRsCsv(fs.readFileSync(p, 'utf8')).map(r => {
    const unit = r['書かれていた単位'] as GkCorrectionUnit;
    if (!UNITS.includes(unit)) throw new Error(`補正一覧の単位が読めない: ${r['書かれていた単位']}`);
    const edition = Number(r['版']), sheetRow = Number(r['旧DB:シート行']);
    if (!Number.isInteger(edition) || !Number.isInteger(sheetRow)) throw new Error(`補正一覧の版・シート行が読めない: ${r['版']} ${r['旧DB:シート行']}`);
    const y = (r['予算年度'] ?? '').trim(), col = (r['列'] ?? '').trim();
    if (y !== '' && !/^\d{4}$/u.test(y)) throw new Error(`補正一覧の予算年度が読めない: ${y}`);
    return { edition, sheetRow, ministry: r['府省庁'] ?? '', name: r['事業名'] ?? '', unit, reason: r['理由'] ?? '', ...(y === '' ? {} : { year: Number(y) }), ...(col === '' ? {} : { column: col }) };
  });
}

interface Inputs { schema: string; note: string; downloadedAt: string; inputs: Record<string, { year: number; url: string; sha256: string; bytes: number }> }

if (mode === 'record') {
  const [downloadedAt] = rest;
  if (!recordPath || !downloadedAt) throw new Error(usage);
  const inputs: Inputs['inputs'] = {};
  for (const s of GK_SOURCES) {
    const b = fs.readFileSync(path.join(rawDir, s.file));
    inputs[s.file] = { year: s.year, url: s.url, sha256: sha256(b), bytes: b.length };
  }
  const rec: Inputs = {
    schema: 'nihon-no-yosan/gyoukaku-inputs/v0',
    note: '行政改革・効率化推進事務局のサイト（www.gyoukaku.go.jp）の「行政事業レビューシートの主要事項のデータベース」の Excel（2014〜2023 年度版。2022・2023 年度版は zip）。各年度のページのリンクから取得した',
    downloadedAt,
    inputs,
  };
  fs.writeFileSync(recordPath, JSON.stringify(rec, null, 1) + '\n');
  console.log(`recorded ${Object.keys(inputs).length} files`);
} else if (mode === 'build') {
  const [outDir, yearsArg] = rest;
  if (!recordPath || !outDir) throw new Error(usage);
  const rec = JSON.parse(fs.readFileSync(recordPath, 'utf8')) as Inputs;
  const years = yearsArg ? yearsArg.split(',').map(Number) : GK_SOURCES.map(s => s.year);
  // 補正一覧（inputs.json と同じディレクトリの corrections.csv）。元の Excel で、金額の欄に別の単位で書いたとみられる行
  const corrections = readCorrections(path.join(path.dirname(recordPath), 'corrections.csv'));
  for (const year of years) {
    const src = GK_SOURCES.find(s => s.year === year);
    if (!src) throw new Error(`年度 ${year} の元ファイルが無い`);
    const b = fs.readFileSync(path.join(rawDir, src.file));
    const r = rec.inputs[src.file];
    if (!r || r.sha256 !== sha256(b) || r.bytes !== b.length) throw new Error(`${src.file} が記録と違う`);
    const t0 = Date.now();
    const { headers, rows } = readGkSheet(rawDir, src);
    const info = readGkHeaders(headers);
    if (info.base !== year) throw new Error(`${src.file}: 見出しから読んだ版の年度 ${info.base} が ${year} と違う`);
    const out = convertGk(info, rows, corrections);
    const dir = path.join(outDir, String(year));
    const work = path.join(outDir, 'work', String(year));
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(work, { recursive: true });
    const files: Record<string, FileInfo> = {};
    for (const k of GK_TABLE_KEYS) {
      // 支出先の表は、伏せる前のものを work/ に置く（伏せるのは redact で、全年度の法人の名前を集めてから）
      const spend = SPEND.includes(k);
      const f = writeCsv(spend ? work : dir, tableFile(k, year), GK_COLUMNS[k], out.tables[k]);
      if (!spend) files[`${year}/${tableFile(k, year)}`] = f;
    }
    const aHeader = ['year', 'sheetRow', 'ministry', 'name', 'table', 'column', 'header', 'raw', 'reason'];
    files[`${year}/anomalies.csv`] = writeCsv(dir, 'anomalies.csv', aHeader, out.anomalies.map(a => Object.fromEntries(aHeader.map(h => [h, String(a[h as keyof typeof a])]))));
    const reasons: Record<string, number> = {};
    for (const a of out.anomalies) reasons[`${a.table}:${a.column}:${a.reason}`] = (reasons[`${a.table}:${a.column}:${a.reason}`] ?? 0) + 1;
    const summary = readSummary(outDir);
    summary[String(year)] = { source: { file: src.file, ...r }, headerColumns: headers.length, usedColumns: info.columns.length, stats: out.stats, anomalies: reasons, files };
    writeSummary(outDir, summary);
    console.log(`${year}: ${out.stats.sheetRows - out.stats.skippedRows} 事業, ${GK_TABLE_KEYS.map(k => `${k}=${out.tables[k].length}`).join(' ')}, anomalies=${out.anomalies.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
} else if (mode === 'redact') {
  // 全年度の支出先の表から、法人番号の付いた名前と、法人の種類の語を含む名前を集め、年度（版）ごとに伏せる
  const outDir = rawDir;
  const years = recordPath ? recordPath.split(',').map(Number) : GK_SOURCES.map(s => s.year);
  const read = (year: number, k: GkTableKey): Rec[] => readRsCsv(fs.readFileSync(path.join(outDir, 'work', String(year), tableFile(k, year)), 'utf8'));
  const lists = readPayeeNameLists();
  const known = new Set<string>();
  for (const year of years) {
    for (const r of read(year, '5-1')) addKnown(known, r['支出先名'], r['法人番号']);
    for (const r of read(year, '5-4')) addKnown(known, r['契約先名(国庫債務負担行為等による契約)'], r['契約先の法人番号(国庫債務負担行為等による契約)']);
  }
  const summary = readSummary(outDir);
  for (const year of years) {
    const input = { '5-1': read(year, '5-1'), '5-2': [], '5-3': read(year, '5-3'), '5-4': read(year, '5-4') };
    const red = redactSpend(input, { lists, knownCorpNames: known });
    const entry = summary[String(year)] as { files: Record<string, FileInfo>; redaction?: SpendRedactReport };
    for (const k of SPEND) entry.files[`${year}/${tableFile(k, year)}`] = writeCsv(path.join(outDir, String(year)), tableFile(k, year), GK_COLUMNS[k], red.tables[k as '5-1']);
    entry.redaction = red.report;
    fs.writeFileSync(path.join(outDir, String(year), 'kept-names-without-corp-number.txt'), red.keptNames.map(([n, c]) => `${c}\t${n}`).join('\n') + '\n');
    console.log(`${year}: 伏せた名前 ${red.report.maskedDistinctNames}、5-1 の伏せた行 ${red.report.stat['5-1']?.nameMaskedRows}`);
  }
  writeSummary(outDir, summary);
} else if (mode === 'manifest') {
  const outDir = rawDir;
  const [manifestPath] = rest;
  if (!recordPath || !manifestPath) throw new Error(usage);
  const terms = JSON.parse(fs.readFileSync(recordPath, 'utf8')) as { domains: Record<string, { status: string; basis: string; url: string }> };
  const t = terms.domains['gyoukaku.go.jp'];
  if (!t || t.status !== 'pdl1.0' || t.basis !== 'page-read') throw new Error('terms.json の gyoukaku.go.jp が、本文を読んだ PDL1.0 でない');
  const summary = readSummary(outDir) as Record<string, { source: { file: string; url: string; sha256: string; bytes: number }; stats: { sheetRows: number; skippedRows: number }; files: Record<string, FileInfo>; redaction?: SpendRedactReport }>;
  const files: Record<string, FileInfo> = {};
  const editions: Record<string, unknown> = {};
  for (const s of GK_SOURCES) {
    const e = summary[String(s.year)];
    if (!e?.redaction) throw new Error(`${s.year} 年度版の build・redact が済んでいない`);
    for (const k of GK_TABLE_KEYS) {
      const name = `${s.year}/${tableFile(k, s.year)}`;
      const f = e.files[name];
      if (!f) throw new Error(`summary.json に ${name} が無い`);
      // 書いたあとに変わっていないか、ファイルで確かめる
      const b = fs.readFileSync(path.join(outDir, name));
      if (sha256(b) !== f.sha256 || b.length !== f.bytes) throw new Error(`${name} が summary.json と違う`);
      files[name] = f;
    }
    editions[String(s.year)] = { source: e.source, projects: e.stats.sheetRows - e.stats.skippedRows, redaction: e.redaction };
  }
  const manifest = {
    schema: 'nihon-no-yosan/gyoukaku-manifest/v0',
    note: '行政改革・効率化推進事務局の「行政事業レビューシートの主要事項のデータベース」（2014〜2023 年度版の Excel）の事業シートを、行政事業レビュー見える化サイト（RS システム）の CSV の形（1-2・2-1・2-2・5-1・5-3・5-4）に組み替えた。' +
      '加工は、(1) 列の組み替えと名前の付け替え（RS の列の名前。RS に無い列は「旧DB:」を付けて残す）、(2) 金額を百万円から円に、割合を百分率に、年度を西暦に直すこと、(3) 文字の正規化（NFKC）と前後の空白の除去、' +
      '(4) 支出先の表で、個人名の可能性がある名前を伏せること（伏せた箇所は「非表示（個人名の可能性あり）」）、' +
      '(5) 金額の欄（百万円）に別の単位（円・千円・兆円）で書いたとみられる事業の行を、補正一覧（datasets/gyoukaku-v0/corrections.csv）の行だけ、その単位で読むこと（2-1 の「旧DB:補正」に直し方と理由。元のセルの値はその行の額から戻せる）。読めない値は空にした（元の値は直さない）。機械的な規則による加工で、取りこぼしや誤りがありうる。' +
      `出典: 行政改革・効率化推進事務局ホームページ（https://www.gyoukaku.go.jp/index.html）の主要事項のデータベースを加工して作成。利用条件: ${t.url}（PDL1.0 に準拠）。加工したものを、国（府省庁）が作ったように見せない。` +
      '元ファイルの URL・SHA-256・取得日は datasets/gyoukaku-v0/inputs.json。作り方と限界は docs/guides/gyoukaku.md',
    source: { inputs: 'inputs.json', terms: [t.url] },
    editions,
    files,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  console.log(`manifest: ${Object.keys(files).length} ファイル`);
} else throw new Error(usage);
