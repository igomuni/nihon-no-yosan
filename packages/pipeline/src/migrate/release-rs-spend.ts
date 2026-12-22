/**
 * 作業環境で名前を伏せて作った `rs-spend-v0.tar.gz`（`package-rs-spend.ts` の出力）を確かめて、リリースに置く形にする。仕様: docs/guides/web-publish.md
 *
 * 使い方: node packages/pipeline/src/migrate/release-rs-spend.ts <tar.gz を展開したディレクトリ> <tar.gz> <terms.json> <datasets/rs-v0/inputs.json> <出力ディレクトリ> <リリースのタグ>
 * - RS の配布物は、伏せる前の氏名を含むので、公開のリポジトリには置けない。GitHub Actions は、伏せたあとのものだけを受け取り、ここで次を確かめる。違えば止まる。
 *   (1) 入っているファイルが manifest と全件一致する  (2) 元にした CSV の SHA-256（manifest の `source.inputs`）が、`inputs.json` の記録と同じ
 *   (3) 今の規則をもう一度かけても、1 バイトも変わらない（今の規則で伏せる名前が、残っていない）  (4) `terms.json` で、利用条件が公開してよい状態
 * - 出力: `rs-spend-v0.tar.gz`（受け取ったもののまま）、`manifest.json`、`release.json`
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertSpendColumns, parseCsv, redactSpend, SPEND_KEYS, type Rec, type SpendKey } from '@nihon-no-yosan/core';
import { readPayeeNameLists } from '../payee-lists.ts';

const [dir, tarPath, termsPath, inputsPath, outDir, tag] = process.argv.slice(2);
if (!dir || !tarPath || !termsPath || !inputsPath || !outDir || !tag) throw new Error('usage: release-rs-spend.ts <dir> <tar.gz> <terms.json> <inputs.json> <outDir> <tag>');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const readJson = (p: string): unknown => JSON.parse(fs.readFileSync(p, 'utf8'));

const domains = (readJson(termsPath) as { domains: Record<string, { status: string; basis: string }> }).domains;
for (const d of ['rssystem.go.jp', 'houjin-bangou.nta.go.jp']) {
  const t = domains[d];
  if (!t || t.status !== 'pdl1.0' || t.basis !== 'page-read') throw new Error(`${d} の利用条件が、公開してよい状態でない: ${JSON.stringify(t)}`);
}

const manifestBytes = fs.readFileSync(path.join(dir, 'manifest.json'));
const manifest = JSON.parse(manifestBytes.toString('utf8')) as { source: { inputs?: Record<string, string> }; files: Record<string, { sha256: string; bytes: number }> };
const names = Object.keys(manifest.files);
for (const n of names) {
  const b = fs.readFileSync(path.join(dir, n));
  if (sha256(b) !== manifest.files[n]!.sha256 || b.length !== manifest.files[n]!.bytes) throw new Error(`${n} が manifest と違う`);
}

const record = (readJson(inputsPath) as { editions: Record<string, { inputs: Record<string, { sha256: string }> }> }).editions;
const used = manifest.source.inputs ?? {};
for (const [ed, e] of Object.entries(record)) {
  for (const [name, r] of Object.entries(e.inputs)) {
    if (!SPEND_KEYS.some(k => name.startsWith(`${k}_`))) continue;
    if (used[`${ed}/${name}`] !== r.sha256) throw new Error(`${ed}/${name}: 元にした CSV が inputs.json の記録と違う。今の CSV から作り直して、ブランチに置き直す`);
  }
}
if (names.length !== Object.keys(used).length) throw new Error(`ファイルの数が、元にした CSV の数と違う: ${names.length}`);

const lists = readPayeeNameLists();
const cell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
for (const ed of [...new Set(names.map(n => n.split('/')[0]!))]) {
  const header = {} as Record<SpendKey, string[]>;
  const input = {} as Record<SpendKey, Rec[]>;
  const fileOf = {} as Record<SpendKey, string>;
  for (const k of SPEND_KEYS) {
    const hit = names.filter(n => n.startsWith(`${ed}/${k}_`));
    if (hit.length !== 1) throw new Error(`${ed}: ${k} のファイルが 1 つでない: ${hit.length}`);
    fileOf[k] = hit[0]!;
    const [head = [], ...body] = parseCsv(fs.readFileSync(path.join(dir, hit[0]!), 'utf8').replace(/^\uFEFF/, ''));
    assertSpendColumns(k, head);
    header[k] = head;
    input[k] = body.filter(r => r.length > 1 || (r[0] ?? '') !== '').map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }
  const { tables } = redactSpend(input, { lists });
  for (const k of SPEND_KEYS) {
    const lines = [header[k].map(cell).join(','), ...tables[k].map(r => header[k].map(h => cell(r[h] ?? '')).join(','))];
    // 名前は、ログに出さない（公開のリポジトリでは、Actions のログも誰でも見られる）
    if (sha256(Buffer.from('\uFEFF' + lines.join('\n') + '\n', 'utf8')) !== manifest.files[fileOf[k]]!.sha256)
      throw new Error(`${fileOf[k]}: 今の規則で伏せる名前が残っている。今の規則で作り直して、ブランチに置き直す`);
  }
}

fs.mkdirSync(outDir, { recursive: true });
const tar = fs.readFileSync(tarPath);
fs.writeFileSync(path.join(outDir, 'rs-spend-v0.tar.gz'), tar);
fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestBytes);
fs.writeFileSync(
  path.join(outDir, 'release.json'),
  JSON.stringify({ tag, asset: 'rs-spend-v0.tar.gz', sha256: sha256(tar), bytes: tar.length, manifestSha256: sha256(manifestBytes), files: names.length + 1 }, null, 1) + '\n',
);
console.log(`確かめた: ${names.length} ファイル、tar.gz ${tar.length} bytes`);
