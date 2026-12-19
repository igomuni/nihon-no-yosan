/**
 * 過去年度の予算書・決算書のデータセット（mof-history-v0）の元ファイルを、財務省の予算書・決算書データベース（www.bb.mof.go.jp）から取る。仕様: docs/guides/mof-history.md
 *
 * 使い方: node scripts/datasets/mof-history-v0/fetch.ts <保存先>
 * - CSV の zip: `datasets/mof-history-v0/inputs.json` の全部を `https://www.bb.mof.go.jp/server/{年}/csv/{名前}` から `<保存先>/zip/` に取り、SHA-256・バイト数を照合する（違えば止まる）。
 * - 予算書【XML版】: `jikou-inputs.json`（当初）と `jikou-hosei-inputs.json`（補正）の帳票ごとに、目次 `https://www.bb.mof.go.jp/server/{年}/html/{帳票}menu.html` と、
 *   目次が挙げる XML `https://www.bb.mof.go.jp/server/{年}/xml/{名前}` を `<保存先>/xml/mof_{年}/xml/` に取る（各 CLI の XML の置き場の形）。
 *   目次と XML の集合の照合は、CLI の build が記録と比べて行う（ここでは目次の SHA-256 だけ先に確かめる）。
 * - ブラウザの User-Agent で取る。同時に 4 件まで。失敗は 3 回まで取り直す。保存先に同じ名前のファイルが既にあれば、取らずにそれを使う（照合は同じ）。
 * - www.bb.mof.go.jp は、GitHub Actions のサーバーには、ある zip にも 404 を返す（2026-12-19）。そのため fetch.sh が、先にブランチ `inputs/mof-history-v0` の元ファイルを保存先に置く。
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { decodeEucJpMenu, parseMenuXmlFileNames } from '../../../packages/pipeline/src/build/mof-xml.ts';

const [dest] = process.argv.slice(2);
if (!dest) throw new Error('usage: fetch.ts <destDir>');
const BASE = 'https://www.bb.mof.go.jp/server';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(p, 'utf8')) as T;

async function get(url: string): Promise<Buffer> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      last = e;
      await new Promise(res => setTimeout(res, (i + 1) * 5000));
    }
  }
  throw new Error(`取れなかった: ${url}: ${String(last)}`);
}
async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await f(items[i++]!); }));
}

// CSV の zip
const zipRec = readJson<{ inputs: Record<string, { sha256: string; bytes: number }> }>('datasets/mof-history-v0/inputs.json').inputs;
fs.mkdirSync(path.join(dest, 'zip'), { recursive: true });
await pool(Object.entries(zipRec), 4, async ([name, e]) => {
  const year = name.slice(2, 6);
  const local = path.join(dest, 'zip', name);
  const b = fs.existsSync(local) ? fs.readFileSync(local) : await get(`${BASE}/${year}/csv/${name}`);
  if (sha256(b) !== e.sha256 || b.length !== e.bytes) throw new Error(`${name} が inputs.json と違う`);
  fs.writeFileSync(path.join(dest, 'zip', name), b);
});
console.log(`zip: ${Object.keys(zipRec).length} 本、照合済み`);

// 予算書【XML版】
type Rec = { documentId: string; menuSha256: string; xmlFiles: number };
const docs: Rec[] = [
  ...Object.values(readJson<{ jikou: Record<string, Rec> }>('datasets/mof-history-v0/jikou-inputs.json').jikou),
  ...Object.values(readJson<{ hosei: Record<string, Rec> }>('datasets/mof-history-v0/jikou-hosei-inputs.json').hosei),
];
let xmlCount = 0;
for (const d of docs) {
  const year = d.documentId.slice(0, 4);
  const dir = path.join(dest, 'xml', `mof_${year}`, 'xml');
  fs.mkdirSync(dir, { recursive: true });
  const menuPath = path.join(dir, `${d.documentId}menu.html`);
  const menu = fs.existsSync(menuPath) ? fs.readFileSync(menuPath) : await get(`${BASE}/${year}/html/${d.documentId}menu.html`);
  if (sha256(menu) !== d.menuSha256) throw new Error(`${d.documentId}: 目次の SHA-256 が記録と違う`);
  fs.writeFileSync(path.join(dir, `${d.documentId}menu.html`), menu);
  const files = parseMenuXmlFileNames(decodeEucJpMenu(menu).text);
  if (files.length !== d.xmlFiles) throw new Error(`${d.documentId}: 目次の XML の数 ${files.length} が記録 ${d.xmlFiles} と違う`);
  await pool(files, 4, async f => {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) fs.writeFileSync(p, await get(`${BASE}/${year}/xml/${f}`));
  });
  xmlCount += files.length;
  console.log(`${d.documentId}: 目次と XML ${files.length} 件`);
}
console.log(`XML: ${docs.length} 帳票、${xmlCount} 件`);
