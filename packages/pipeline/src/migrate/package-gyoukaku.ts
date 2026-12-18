/**
 * 昔の行政事業レビューのデータセット（`gyoukaku-v0`）を、GitHub Releases に置く tar.gz にまとめる。仕様: docs/guides/gyoukaku.md、docs/guides/web-publish.md
 *
 * 使い方: node packages/pipeline/src/migrate/package-gyoukaku.ts <変換の出力ディレクトリ（`2014/`〜`2023/` を持つ）> datasets/gyoukaku-v0/manifest.json datasets/terms.json <出力ディレクトリ> [リリースのタグ（既定 dataset-gyoukaku-v0）]
 * - 入れるのは、manifest の files（年度ごとの 6 表の CSV。名前を伏せたあと）と `manifest.json` だけ。
 *   同じディレクトリにある `anomalies.csv`（元のセルの文字をそのまま持つ）と `kept-names-without-corp-number.txt`（確認用）は入れない。
 * - manifest の全ファイルが、ディレクトリにあり、SHA-256 とバイト数が一致しなければ止まる。
 * - 公開してよいのは、`terms.json` で `gyoukaku.go.jp` が、利用条件の本文を読んだ（`basis` = `page-read`）PDL1.0（`status` = `pdl1.0`）のとき。違えば止まる。
 * - 出力: `gyoukaku-v0.tar.gz`、`release.json`。tar.gz のバイト列は作るたびに変わりうるので、リリースに置いたものを正とする。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const [srcDir, manifestPath, termsPath, outDir, tag = 'dataset-gyoukaku-v0'] = process.argv.slice(2);
if (!srcDir || !manifestPath || !termsPath || !outDir) throw new Error('usage: package-gyoukaku.ts <convertOutDir> <manifest.json> <terms.json> <outDir> [tag]');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

const t = (JSON.parse(fs.readFileSync(termsPath, 'utf8')) as { domains: Record<string, { status: string; basis: string }> }).domains['gyoukaku.go.jp'];
if (!t || t.status !== 'pdl1.0' || t.basis !== 'page-read') throw new Error(`gyoukaku.go.jp の利用条件が、公開してよい状態でない: ${JSON.stringify(t)}`);

const manifestBytes = fs.readFileSync(manifestPath);
const manifest = JSON.parse(manifestBytes.toString('utf8')) as { files: Record<string, { sha256: string; bytes: number }> };
const rels = Object.keys(manifest.files);
if (rels.length === 0) throw new Error('manifest の files が空');

fs.mkdirSync(outDir, { recursive: true });
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'gyoukaku-v0-'));
const problems: string[] = [];
for (const rel of rels) {
  const e = manifest.files[rel]!;
  const b = fs.readFileSync(path.join(srcDir, rel));
  if (b.length !== e.bytes || sha256(b) !== e.sha256) {
    problems.push(rel);
    continue;
  }
  fs.mkdirSync(path.join(staging, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(staging, rel), b);
}
if (problems.length > 0) throw new Error(`manifest と一致しないファイル: ${problems.join(', ')}`);
fs.writeFileSync(path.join(staging, 'manifest.json'), manifestBytes);

const list = [...rels, 'manifest.json'].sort();
const listFile = path.join(staging, '.list');
fs.writeFileSync(listFile, list.join('\n') + '\n');
const tarPath = path.resolve(outDir, 'gyoukaku-v0.tar.gz');
// 持ち主を 0 にする指定は、bsdtar（macOS）と GNU tar で書き方が違う
const gnuTar = execFileSync('tar', ['--version']).toString().includes('GNU tar');
const owner = gnuTar ? ['--owner=0', '--group=0', '--numeric-owner'] : ['--uid', '0', '--gid', '0'];
execFileSync('tar', ['-czf', tarPath, ...owner, '-C', staging, '-T', listFile], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
fs.rmSync(staging, { recursive: true, force: true });
const tarBytes = fs.readFileSync(tarPath);
fs.writeFileSync(
  path.join(outDir, 'release.json'),
  JSON.stringify({ tag, asset: 'gyoukaku-v0.tar.gz', sha256: sha256(tarBytes), bytes: tarBytes.length, manifestSha256: sha256(manifestBytes), files: list.length }, null, 1) + '\n',
);
console.log(`files: ${list.length}, tar.gz: ${tarBytes.length} bytes`);
