/**
 * 昔の年度（2014〜2020）の RS タブの事業の予算内訳を、目名で予算書の項につないだ結果を、行ごとに書き出す（`rs-old-link.ts`）。仕様: docs/guides/rs-link.md の「昔の年度（目名でつなぐ）」
 *
 * 使い方: node packages/pipeline/src/build/rs-old-link-cli.ts <RS の CSV のディレクトリ（古い版から `,` でつなぐ）> <昔の行政事業レビューのデータセット> <予算の一生のデータのディレクトリ（lifecycle/）> <出力ディレクトリ>
 * 入力: RS の 1-2・2-1・2-2、昔の DB の各版の 1-2・2-1・2-2、`data.json.gz`（項）・`moku.json.gz`（目）（`npm run build:data` の出力）
 * 出力: rs-old-link.csv（予算内訳の行ごとのつなぎ。結べない行は候補の項も）、rs-old-link-stats.json（年度ごと・状態ごとの行数・額、事業の数）
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { nameKey, readRsCsv, type LifecycleKou, type LifecycleMokuData, type Rec } from '@nihon-no-yosan/core';
import { buildRsJigyo } from './rs-jigyo.ts';
import { buildRsLink } from './rs-link.ts';

const [rsArg, gyoukakuDir, lifecycleDir, outDir] = process.argv.slice(2);
if (!rsArg || !gyoukakuDir || !lifecycleDir || !outDir) throw new Error('usage: rs-old-link-cli.ts <rsDirs> <gyoukakuDir> <lifecycleDir> <outDir>');
const gunzip = <T>(f: string): T => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(lifecycleDir, f))).toString('utf8')) as T;
const { kous } = gunzip<{ kous: LifecycleKou[] }>('data.json.gz');
const moku = gunzip<LifecycleMokuData>('moku.json.gz');
const mokuKeys = new Set(moku.nodes.map(n => `${moku.kous[n[0]]!}|${nameKey(n[2])}`));
const csvIn = (dir: string, re: RegExp): Rec[] => {
  const f = fs.readdirSync(dir).find(x => re.test(x));
  if (!f) throw new Error(`CSV が無い: ${re} (${dir})`);
  return readRsCsv(fs.readFileSync(path.join(dir, f), 'utf8'));
};
const sources = rsArg.split(',').map(dir => ({
  overview: csvIn(dir, /^1-2_.*基本情報_事業概要等\.csv$/),
  summary: csvIn(dir, /^2-1_.*予算・執行_サマリ\.csv$/),
  links: buildRsLink(csvIn(dir, /^2-2_.*予算・執行_予算種別・歳出予算項目\.csv$/), kous, (kouId, key) => mokuKeys.has(`${kouId}|${key}`)).rows,
}));
const gk = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023].map(edition => {
  const dir = path.join(gyoukakuDir, String(edition));
  return { edition, overview: csvIn(dir, /^1-2_旧DB_\d{4}_基本情報_事業概要等\.csv$/), summary: csvIn(dir, /^2-1_旧DB_\d{4}_予算・執行_サマリ\.csv$/), budget: csvIn(dir, /^2-2_旧DB_\d{4}_予算・執行_予算種別・歳出予算項目\.csv$/) };
});
const book = { kous, moku: moku.nodes.filter(n => n[5] !== null).map(n => [moku.kous[n[0]]!, n[2], n[5]] as const) };
const data = buildRsJigyo(sources, gk, book);
if (!data.oldLink) throw new Error('昔の年度のつなぎが作られなかった');
const ovOf = new Map(gk.flatMap(g => g.overview.map(r => [`${g.edition}|${r['旧DB:シート行']}`, r] as const)));

const cell = (v: unknown): string => {
  const s = String(v);
  return /[",\n\r]/u.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
fs.mkdirSync(outDir, { recursive: true });
const head = ['year', 'edition', 'sheet_row', 'jigyo_id', 'ministry', 'bureau', 'jigyo_name', 'account', 'moku', 'yen', 'status', 'kou_id', 'candidates'];
const body = data.oldLink.rows.map(r => {
  const ov = ovOf.get(`${r.edition}|${r.sheetRow}`)!;
  return [r.year, r.edition, r.sheetRow, data.jigyo[r.jigyo]![0], ov['府省庁'] ?? '', ov['局・庁'] ?? '', ov['事業名'] ?? '', ov['旧DB:会計区分'] ?? '', r.moku, r.yen ?? '', r.status, r.kouId, r.candidates.join(' / ')];
});
fs.writeFileSync(path.join(outDir, 'rs-old-link.csv'), '\uFEFF' + [head, ...body].map(r => r.map(cell).join(',')).join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'rs-old-link-stats.json'), JSON.stringify(data.oldLink.stats, null, 1) + '\n');
console.log(`rows ${body.length}`);
console.log(JSON.stringify(data.oldLink.stats));
