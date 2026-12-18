/**
 * RS（行政事業レビュー）の CSV のデータセット（`rs-v0`）を、GitHub Releases に置く tar.gz にまとめる。仕様: docs/guides/web-publish.md
 *
 * 使い方: node packages/pipeline/src/migrate/package-rs.ts <RS の CSV の親ディレクトリ（`2025/`・`2026/` を持つ）> <terms.json> <出力ディレクトリ> [リリースのタグ（既定 dataset-rs-v0）] [版（年度版。`,` でつなぐ。古い順。既定 2025,2026）]
 * - 入れるのは、版ごとに、画面のデータ作り（`web-data-cli.ts`）に使う 3 ファイル（1-2 事業概要等、2-1 予算・執行サマリ、2-2 予算種別・歳出予算項目）を、そのまま（手を加えずに）と、`manifest.json`。ほかの CSV は入れない。
 *   tar.gz の中の置き場は、`<版>/<ファイル名>`（展開先は `data/download/rs/`）。
 * - 公開してよいのは、`terms.json` で `rssystem.go.jp` が、利用条件の本文を読んだ（`basis` = `page-read`）PDL1.0（`status` = `pdl1.0`）のとき。違えば止まる。
 * - 出力: `manifest.json`（ファイル名・SHA-256・バイト数。`datasets/rs-v0/manifest.json` に置く）、`rs-v0.tar.gz`、`release.json`（タグ・tar.gz の SHA-256・バイト数・manifest の SHA-256・ファイル数）。
 *   tar の並びは決まっているが、tar.gz のバイト列は作るたびに変わりうるので、リリースに置いたものを正とする。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const [csvRoot, termsPath, outDir, tag = 'dataset-rs-v0', editionsArg = '2025,2026'] = process.argv.slice(2);
if (!csvRoot || !termsPath || !outDir) throw new Error('usage: package-rs.ts <rsCsvRoot> <terms.json> <outDir> [tag] [editions]');
const editions = editionsArg.split(',');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

const rs = (JSON.parse(fs.readFileSync(termsPath, 'utf8')) as { domains: Record<string, { status: string; basis: string }> }).domains['rssystem.go.jp'];
if (!rs || rs.status !== 'pdl1.0' || rs.basis !== 'page-read') throw new Error(`rssystem.go.jp の利用条件が、公開してよい状態でない: ${JSON.stringify(rs)}`);

const WANTED = [/^1-2_.*基本情報_事業概要等\.csv$/, /^2-1_.*予算・執行_サマリ\.csv$/, /^2-2_.*予算・執行_予算種別・歳出予算項目\.csv$/];
const rels: string[] = [];
const files: Record<string, { sha256: string; bytes: number }> = {};
for (const ed of editions) {
  const dir = path.join(csvRoot, ed);
  for (const re of WANTED) {
    const hit = fs.readdirSync(dir).filter(f => re.test(f));
    if (hit.length !== 1) throw new Error(`${ed}: ${re} に合うファイルが 1 つでない: ${hit.length}`);
    const rel = `${ed}/${hit[0]!}`;
    const b = fs.readFileSync(path.join(csvRoot, rel));
    rels.push(rel);
    files[rel] = { sha256: sha256(b), bytes: b.length };
  }
}
rels.sort();

fs.mkdirSync(outDir, { recursive: true });
const manifest = {
  schema: 'nihon-no-yosan/rs-manifest/v1',
  note: `行政事業レビュー見える化サイト（RS システム）の CSV（${editions.join('・')} 年度版）のうち、画面のデータ作りに使う 3 ファイルずつを、手を加えずに入れた（サイトの配布物の ZIP を展開した CSV。ZIP と CSV の SHA-256 は datasets/rs-v0/inputs.json）。いずれも、2026 年 11 月の様式変更（サイトの更新は 2026-11-27）のあとの版。見出しが全角のかっこ・スラッシュ・ハイフンで、数のセルの後ろに空白があるものがあるため、読む側が見出しを NFKC にし、セルの前後の空白を除く。出典: 行政事業レビュー見える化サイト（https://rssystem.go.jp）。利用条件: https://rssystem.go.jp/terms（PDL1.0 に準拠）。サイトのページに、2025 年度版は「データは 2026 年 1 月 19 日時点」、2026 年度版は「データは 2026 年 10 月 24 日時点」とある`,
  source: { pages: Object.fromEntries(editions.map(e => [e, `https://rssystem.go.jp/download-csv/${e}`])), terms: 'https://rssystem.go.jp/terms' },
  files,
};
const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 1) + '\n');
fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestBytes);

// tar.gz は、`<版>/<CSV>` と manifest.json を置く（展開先 `data/download/rs/`）。macOS の拡張属性・UID を入れない
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-v0-'));
for (const rel of rels) {
  fs.mkdirSync(path.dirname(path.join(staging, rel)), { recursive: true });
  fs.copyFileSync(path.join(csvRoot, rel), path.join(staging, rel));
}
fs.copyFileSync(path.join(outDir, 'manifest.json'), path.join(staging, 'manifest.json'));
const list = [...rels, 'manifest.json'].sort();
const listFile = path.join(staging, '.list');
fs.writeFileSync(listFile, list.join('\n') + '\n');
const tarPath = path.resolve(outDir, 'rs-v0.tar.gz');
// 持ち主を 0 にする指定は、bsdtar（macOS）と GNU tar（Linux・GitHub Actions）で書き方が違う
const gnuTar = execFileSync('tar', ['--version']).toString().includes('GNU tar');
const owner = gnuTar ? ['--owner=0', '--group=0', '--numeric-owner'] : ['--uid', '0', '--gid', '0'];
execFileSync('tar', ['-czf', tarPath, ...owner, '-C', staging, '-T', listFile], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
fs.rmSync(staging, { recursive: true, force: true });
const tarBytes = fs.readFileSync(tarPath);
fs.writeFileSync(
  path.join(outDir, 'release.json'),
  JSON.stringify({ tag, asset: 'rs-v0.tar.gz', sha256: sha256(tarBytes), bytes: tarBytes.length, manifestSha256: sha256(manifestBytes), files: list.length }, null, 1) + '\n',
);
console.log(`files: ${list.length}, tar.gz: ${tarBytes.length} bytes`);
