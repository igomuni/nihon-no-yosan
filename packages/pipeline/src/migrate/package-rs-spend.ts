/**
 * RS の支出先の CSV のデータセット（`rs-spend-v0`）を、文字をそろえ（NFKC・前後の空白の除去）、個人名の可能性がある名前を伏せて、GitHub Releases に置く tar.gz にまとめる。仕様: docs/guides/rs-spend.md
 *
 * 使い方: node packages/pipeline/src/migrate/package-rs-spend.ts <RS の CSV の親ディレクトリ（`2025/`・`2026/` を持つ）> <terms.json> <出力ディレクトリ> [リリースのタグ（既定 dataset-rs-spend-v0）] [版（`,` でつなぐ。既定 2025,2026）]
 * - 入れるのは、5-1（支出情報）・5-2（支出ブロックのつながり）・5-3（費目・使途）・5-4（国庫債務負担行為等による契約）を、サイトの配布物から作ったもの（見出しとセルを NFKC にし、前後の空白を除き、個人名の可能性がある名前を伏せる。列・行は元のまま。元号は変えない）と、`manifest.json`。
 * - 公開してよいのは、`terms.json` で `rssystem.go.jp` と `houjin-bangou.nta.go.jp` が、どちらも利用条件の本文を読んだ（`basis` = `page-read`）PDL1.0（`status` = `pdl1.0`）のとき。違えば止まる。
 * - 入力の CSV が、`datasets/rs-v0/inputs.json` の記録（SHA-256・バイト数）と違えば止まる。使った CSV の SHA-256 は manifest の `source.inputs` に残す。
 * - 出力: `manifest.json`（ファイル名・SHA-256・バイト数・伏せた件数）、`rs-spend-v0.tar.gz`、`release.json`、確認用の `kept-names-without-corp-number.txt`（tar.gz には入れない）。
 *   tar.gz のバイト列は作るたびに変わりうるので、リリースに置いたものを正とする。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assertSpendColumns, normalizeRsText, parseCsv, redactSpend, SPEND_KEYS, type Rec, type SpendKey, type SpendRedactReport } from '@nihon-no-yosan/core';
import { readPayeeNameLists } from '../payee-lists.ts';

const [csvRoot, termsPath, outDir, tag = 'dataset-rs-spend-v0', editionsArg = '2025,2026'] = process.argv.slice(2);
if (!csvRoot || !termsPath || !outDir) throw new Error('usage: package-rs-spend.ts <rsCsvRoot> <terms.json> <outDir> [tag] [editions]');
const editions = editionsArg.split(',');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

const domains = (JSON.parse(fs.readFileSync(termsPath, 'utf8')) as { domains: Record<string, { status: string; basis: string }> }).domains;
for (const d of ['rssystem.go.jp', 'houjin-bangou.nta.go.jp']) {
  const t = domains[d];
  if (!t || t.status !== 'pdl1.0' || t.basis !== 'page-read') throw new Error(`${d} の利用条件が、公開してよい状態でない: ${JSON.stringify(t)}`);
}

const WANTED: Record<SpendKey, RegExp> = {
  '5-1': /^5-1_.*支出先_支出情報\.csv$/,
  '5-2': /^5-2_.*支出先_支出ブロックのつながり\.csv$/,
  '5-3': /^5-3_.*支出先_費目・使途\.csv$/,
  '5-4': /^5-4_.*支出先_国庫債務負担行為等による契約\.csv$/,
};
const cell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

fs.mkdirSync(outDir, { recursive: true });
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-spend-v0-'));
const record = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../../datasets/rs-v0/inputs.json'), 'utf8')) as {
  editions: Record<string, { inputs: Record<string, { sha256: string; bytes: number }> }>;
};
const inputs: Record<string, string> = {};
const files: Record<string, { sha256: string; bytes: number; rows: number }> = {};
const redaction: Record<string, SpendRedactReport> = {};
const keptLines: string[] = [];
const lists = readPayeeNameLists();
// 版（年度版）ごとに、別々に、伏せる名前を決めて伏せる（版をまたいで名前を集めない）
for (const ed of editions) {
  const csvDir = path.join(csvRoot, ed);
  const fileOf = {} as Record<SpendKey, string>;
  const header = {} as Record<SpendKey, string[]>;
  const input = {} as Record<SpendKey, Rec[]>;
  for (const k of SPEND_KEYS) {
    const hit = fs.readdirSync(csvDir).filter(f => WANTED[k].test(f));
    if (hit.length !== 1) throw new Error(`${ed}: ${WANTED[k]} に合うファイルが 1 つでない: ${hit.length}`);
    fileOf[k] = hit[0]!;
    // サイトの配布物のまま読み、見出しとセルを NFKC にして前後の空白を除く（全角の英数字・かっこ・スペースを半角にする）。伏せる規則の判定と、出力はこの形
    const raw = fs.readFileSync(path.join(csvDir, hit[0]!));
    const rec = record.editions[ed]?.inputs[hit[0]!];
    if (!rec || rec.sha256 !== sha256(raw) || rec.bytes !== raw.length) throw new Error(`${ed}/${hit[0]} が datasets/rs-v0/inputs.json の記録と違う`);
    inputs[`${ed}/${hit[0]}`] = rec.sha256;
    const [head = [], ...body] = parseCsv(raw.toString('utf8').replace(/^\uFEFF/, ''));
    header[k] = head.map(normalizeRsText);
    assertSpendColumns(k, header[k]);
    input[k] = body.filter(r => r.length > 1 || (r[0] ?? '') !== '').map(r => Object.fromEntries(header[k].map((h, i) => [h, normalizeRsText(r[i] ?? '')])));
  }
  const result = redactSpend(input, { lists });
  redaction[ed] = result.report;
  fs.mkdirSync(path.join(staging, ed), { recursive: true });
  for (const k of SPEND_KEYS) {
    const lines = [header[k].map(cell).join(',')];
    for (const r of result.tables[k]) lines.push(header[k].map(h => cell(r[h] ?? '')).join(','));
    const b = Buffer.from('\uFEFF' + lines.join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(staging, ed, fileOf[k]), b);
    files[`${ed}/${fileOf[k]}`] = { sha256: sha256(b), bytes: b.length, rows: result.tables[k].length };
  }
  for (const [n, c] of result.keptNames) keptLines.push(`${ed}\t${c}\t${n}`);
}

const manifest = {
  schema: 'nihon-no-yosan/rs-spend-manifest/v1',
  note: `行政事業レビュー見える化サイト（RS システム）の CSV（${editions.join('・')} 年度版）のうち、支出先の 4 ファイル（5-1〜5-4）を加工した。いずれも 2026 年 11 月の様式変更（サイトの更新は 2026-11-27）のあとの版。加工は、(1) 見出しとセルの文字の正規化（NFKC。全角の英数字・かっこ・スペースを半角にする。元号は変えない）と前後の空白の除去、(2) 個人名の可能性がある名前を伏せること（版ごとに、別々に決める）。伏せた箇所は「非表示（個人名の可能性あり）」。機械的な規則による加工で、取りこぼしや、伏せすぎがありうる。出典: 行政事業レビュー見える化サイト（https://rssystem.go.jp）を加工して作成。法人番号は、国税庁法人番号公表サイト（国税庁）（https://www.houjin-bangou.nta.go.jp/）を加工して作成。利用条件: https://rssystem.go.jp/terms と https://www.houjin-bangou.nta.go.jp/riyokiyaku/（いずれも PDL1.0 に準拠）。加工したものを、国（府省庁）が作ったように見せない。取得日は datasets/rs-v0/inputs.json`,
  source: { pages: Object.fromEntries(editions.map(e => [e, `https://rssystem.go.jp/download-csv/${e}`])), terms: ['https://rssystem.go.jp/terms', 'https://www.houjin-bangou.nta.go.jp/riyokiyaku/'], inputs },
  redaction,
  files,
};
const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 1) + '\n');
fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestBytes);
fs.writeFileSync(path.join(staging, 'manifest.json'), manifestBytes);
fs.writeFileSync(path.join(outDir, 'kept-names-without-corp-number.txt'), keptLines.join('\n') + '\n');

const list = [...Object.keys(files), 'manifest.json'].sort();
const listFile = path.join(staging, '.list');
fs.writeFileSync(listFile, list.join('\n') + '\n');
const tarPath = path.resolve(outDir, 'rs-spend-v0.tar.gz');
// 持ち主を 0 にする指定は、bsdtar（macOS）と GNU tar（Linux・GitHub Actions）で書き方が違う
const gnuTar = execFileSync('tar', ['--version']).toString().includes('GNU tar');
const owner = gnuTar ? ['--owner=0', '--group=0', '--numeric-owner'] : ['--uid', '0', '--gid', '0'];
execFileSync('tar', ['-czf', tarPath, ...owner, '-C', staging, '-T', listFile], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
fs.rmSync(staging, { recursive: true, force: true });
const tarBytes = fs.readFileSync(tarPath);
fs.writeFileSync(
  path.join(outDir, 'release.json'),
  JSON.stringify({ tag, asset: 'rs-spend-v0.tar.gz', sha256: sha256(tarBytes), bytes: tarBytes.length, manifestSha256: sha256(manifestBytes), files: list.length }, null, 1) + '\n',
);
console.log(`files: ${list.length}, tar.gz: ${tarBytes.length} bytes`);
console.log(JSON.stringify(redaction, null, 1));
