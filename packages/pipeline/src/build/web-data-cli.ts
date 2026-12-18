/**
 * 画面（apps/web）が読む JSON を、基準データからまとめて作る。
 *
 * 使い方: node packages/pipeline/src/build/web-data-cli.ts <基準データのディレクトリ> <出力ディレクトリ> [terms.json] [過去年度のデータセットのディレクトリ] [RS の CSV のディレクトリ（複数は `,` でつなぐ。古い版から新しい版の順）] [落札実績のデータセットのディレクトリ] [昔の行政事業レビューのデータセットのディレクトリ]
 * 基準データのディレクトリ直下の `manifest.json`（公開分の manifest でよい）と `terms.json` から、「出典と利用条件」の `about.json` も作る。
 * 出力:
 *   trend/{kou,jikou,detail}.json.gz   概算要求の年度推移（`docs/guides/trend.md`、`jikou-youkyu.md`、`trend-detail.md`）
 *   mof/{kou,detail}.json.gz           概算要求と当初予算の差（`docs/guides/mof-ui.md`）
 *   lifecycle/data.json.gz             予算の一生の表（`docs/guides/budget-lifecycle.md`）
 *   lifecycle/jikou.json.gz            予算の一生の画面の事項タブ用（`docs/guides/lifecycle-jikou.md`。タブを開いたときに読む）
 *   lifecycle/moku.json.gz             予算の一生の画面の目タブ用（`docs/guides/lifecycle-moku.md`。タブを開いたときに読む）
 *   lifecycle/codes.json.gz            主要経費別・使途別のコードの名前（`datasets/mof-code-tables/code-tables.json` から。`docs/guides/budget-codes.md`）
 *   rs/jigyo.json.gz                   RS の事業の一覧（RS の CSV のディレクトリがあるときだけ。`docs/guides/rs-tab.md`。タブを開いたときに読む）。昔の行政事業レビューのデータセット（`gyoukaku-v0`）のディレクトリもあれば、2014〜2020 年度を足す
 *   procurement/{meta,{年度}}.json.gz  調達ポータルの落札実績（落札実績のデータセットのディレクトリがあるときだけ。`docs/guides/procurement.md`。ページを開いたときに読む）
 *   about.json                         出典と利用条件（`docs/guides/web-publish.md`）
 *   index.json                         データの目録（各ファイルの説明・キーの形・大きさ・SHA-256、読み方の約束、元の CSV の置き場。`docs/guides/ai-access.md`）
 * 出力ディレクトリは git に入れない（`.gitignore` の `data/`）。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { nameKey, readRsCsv, type LifecycleCodeTables, type Rec, type SiteAbout, type SiteAboutAuthority } from '@nihon-no-yosan/core';
import { buildBudgetRequestJikouYoukyu } from './jikou-youkyu.ts';
import { buildJikouLinkData } from './jikou-links.ts';
import { buildLifecycle, lifecycleRequestOnlyRows, lifecycleSources, sameYearPairsOf } from './lifecycle.ts';
import { buildLifecycleJikou, mofRowKouIds, requestOnlyJikou } from './lifecycle-jikou.ts';
import { buildLifecycleMoku, requestOnlyMoku } from './lifecycle-moku.ts';
import { buildBudgetRequestMofUi, mofUiMatchesFromDataset } from './mof-ui.ts';
import { buildRsJigyo } from './rs-jigyo.ts';
import { buildDataCatalog, withColumns } from './data-catalog.ts';
import { buildRsLink } from './rs-link.ts';
import { buildProcurement, type ProcurementManifest } from './procurement.ts';
import { buildBudgetRequestTrend, matchesFromDataset } from './trend.ts';
import { buildBudgetRequestTrendDetail } from './trend-detail.ts';

const [dataset, outDir, termsPath = path.join('datasets', 'terms.json'), historyArg, rsArg, procurementArg, gyoukakuArg] = process.argv.slice(2);
if (!dataset || !outDir) throw new Error('usage: web-data-cli.ts <dataset> <outDir> [terms.json] [historyDataset]');
// 過去年度のデータセット（FY2014〜FY2022。`docs/guides/mof-history.md`）は、ディレクトリがあるときだけ使う（無ければ FY2023 以降だけ）
const historyDir = historyArg && fs.existsSync(historyArg) ? historyArg : undefined;

// RS の CSV（`docs/guides/rs-tab.md`）は、ディレクトリがあるときだけ使う（無ければ RS のタブを出さない）
// 複数の版（2025 年度版、2026 年度版）は、`,` でつなぎ、古い版から新しい版の順に書く。一部だけ無いときは止まる（黙って版を落とさない）
const rsDirs = (rsArg ?? '').split(',').filter(d => d !== '');
const rsDirsFound = rsDirs.filter(d => fs.existsSync(d));
if (rsDirsFound.length > 0 && rsDirsFound.length < rsDirs.length) throw new Error(`RS の CSV のディレクトリが一部無い: ${rsDirs.filter(d => !fs.existsSync(d)).join(', ')}`);

// 調達ポータルの落札実績（`docs/guides/procurement.md`）は、データセット（CSV と manifest）のディレクトリがあるときだけ使う（無ければ「調達を観る」のデータを作らない）
const procurementDir = procurementArg && fs.existsSync(procurementArg) ? procurementArg : undefined;

// 昔の行政事業レビュー（`docs/guides/gyoukaku.md`）は、ディレクトリがあるときだけ、RS のタブに 2014〜2020 年度を足す（無ければ RS の年度だけ）。全版（2014〜2023）の 1-2・2-1 が要る（一部だけ無ければ止まる）
const gyoukakuDir = gyoukakuArg && fs.existsSync(gyoukakuArg) ? gyoukakuArg : undefined;
const GK_EDITIONS = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023];

const fail = (msg: string): never => { throw new Error(msg); };
const matches = matchesFromDataset(dataset);
const trend = buildBudgetRequestTrend({ datasetDir: dataset, matches });
const kouCsv = trend.files['kou.csv'];
const jikou = buildBudgetRequestJikouYoukyu({ datasetDir: dataset, matches, kouCsv });
const detail = buildBudgetRequestTrendDetail({ datasetDir: dataset, matches, kouCsv });
const mof = buildBudgetRequestMofUi({
  datasetDir: dataset,
  matches,
  mofMatches: mofUiMatchesFromDataset(dataset),
  trendKouCsv: kouCsv,
  jikouKouCsv: jikou.files['kou.csv'],
  jikouUi: jikou.ui,
  detailFiles: detail.files,
});

const gz = (v: unknown): Buffer => zlib.gzipSync(JSON.stringify(v), { level: 9, mtime: 0 } as zlib.ZlibOptions);
const requestOnlyRows = lifecycleRequestOnlyRows(mof.data.rows, mof.data.urls, matches, lifecycleSources(historyDir));
const lifecycle = buildLifecycle({ datasetDir: dataset, historyDir, requestOfMofRow: mof.requestOfMofRow, requestOnlyRows });
// 事項（当初予算・補正・概算要求）。項に結べない事項、予算書の事項に置けない要求額があれば止まる（捨てない）
const jikouData = buildJikouLinkData(dataset, historyDir);
const kouIdOfMofRow = mofRowKouIds(dataset);
const lifecycleJikou = buildLifecycleJikou(
  jikouData,
  lifecycle.kous,
  lifecycle.links,
  {
    matched: new Map([...mof.jikouOfMofRow].map(([row, v]) => [kouIdOfMofRow.get(row) ?? fail(`予算書の項の行が無い: ${row}`), v])),
    requestOnly: requestOnlyJikou(requestOnlyRows, mof.details, detail.files['jikou.csv'] ?? fail('no jikou.csv'), sameYearPairsOf(lifecycle)),
  },
);
if (Object.keys(lifecycleJikou.unmatched).length > 0) throw new Error(`項に結べない事項がある: ${JSON.stringify(lifecycleJikou.unmatched)}`);
if (lifecycleJikou.unplaced > 0) throw new Error(`予算書の事項に置けない概算要求の事項がある: ${lifecycleJikou.unplaced}`);
// 目（当初予算・補正・決算・概算要求）。目の項が予算の一生の表に無ければ止まる
const lifecycleMoku = buildLifecycleMoku({
  datasetDir: dataset,
  historyDir,
  sources: lifecycleSources(historyDir),
  kous: lifecycle.kous,
  request: new Map([
    ...[...mof.mokuOfMofRow].map(([row, v]) => [kouIdOfMofRow.get(row) ?? fail(`予算書の項の行が無い: ${row}`), v] as const),
    ...requestOnlyMoku(requestOnlyRows, new Map([...Object.keys(detail.files)].flatMap(f => { const y = /^moku\/(\d{4})\.csv$/.exec(f); return y ? [[Number(y[1]), detail.files[f]!] as const] : []; })), sameYearPairsOf(lifecycle)),
  ]),
});

// RS の事業の一覧。項・目へのつなぎ（`rs-link.ts`）は、結べない行も残し、結べた行だけを一覧のデータに入れる
const rsLinkStats: ReturnType<typeof buildRsLink>['stats'][] = [];
const rsBuilt = rsDirsFound.length > 0 ? (() => {
  const mokuKeys = new Set(lifecycleMoku.data.nodes.map(n => `${lifecycleMoku.data.kous[n[0]]}|${nameKey(n[2])}`));
  const sources = rsDirsFound.map(rsDir => {
    const csv = (re: RegExp): Rec[] => {
      const f = fs.readdirSync(rsDir).find(x => re.test(x));
      if (!f) throw new Error(`RS の CSV が無い: ${re} (${rsDir})`);
      return readRsCsv(fs.readFileSync(path.join(rsDir, f), 'utf8'));
    };
    const link = buildRsLink(csv(/^2-2_.*予算・執行_予算種別・歳出予算項目\.csv$/), lifecycle.kous, (kouId, key) => mokuKeys.has(`${kouId}|${key}`));
    rsLinkStats.push(link.stats);
    return { overview: csv(/^1-2_.*基本情報_事業概要等\.csv$/), summary: csv(/^2-1_.*予算・執行_サマリ\.csv$/), links: link.rows };
  });
  const gk = gyoukakuDir ? GK_EDITIONS.map(edition => {
    const dir = path.join(gyoukakuDir, String(edition));
    const csv = (re: RegExp): Rec[] => {
      const f = fs.existsSync(dir) ? fs.readdirSync(dir).find(x => re.test(x)) : undefined;
      if (!f) throw new Error(`昔の行政事業レビューの CSV が無い: ${re} (${dir})`);
      return readRsCsv(fs.readFileSync(path.join(dir, f), 'utf8'));
    };
    return { edition, overview: csv(/^1-2_旧DB_\d{4}_基本情報_事業概要等\.csv$/), summary: csv(/^2-1_旧DB_\d{4}_予算・執行_サマリ\.csv$/), budget: csv(/^2-2_旧DB_\d{4}_予算・執行_予算種別・歳出予算項目\.csv$/) };
  }) : [];
  // 昔の年度の項へのつなぎ（`rs-old-link.ts`）: 予算書の項と、政府案のある目
  const book = { kous: lifecycle.kous, moku: lifecycleMoku.data.nodes.filter(n => n[5] !== null).map(n => [lifecycleMoku.data.kous[n[0]]!, n[2], n[5]] as const) };
  const { lineage, oldLink, ...data } = buildRsJigyo(sources, gk, book);
  if (oldLink) console.log(`昔の年度の項へのつなぎ（目名）: ${JSON.stringify(oldLink.stats)}`);
  if (lineage) console.log(`昔のレビュー: 版をまたぐつなぎ ${lineage.oldLinks.length}、RS へのつなぎ ${JSON.stringify(lineage.stats.rsLinks)}、RS の系列がたどり着いた版 ${JSON.stringify(lineage.stats.rsSeriesReach)}`);
  return data;
})() : null;

// 調達ポータルの落札実績。コード表（仕様書の PDF から `procurement-codes-cli.ts` で作ったもの）と、取り込みの記録（`manifest.json`）と、全ファイルを照合して作る
const procurementBuilt = procurementDir ? (() => {
  const codes = JSON.parse(fs.readFileSync(path.join(path.dirname(termsPath), 'p-portal-code-tables', 'code-tables.json'), 'utf8')) as { source: { edition: string }; ministries: [string, string][]; methods: [string, string][] };
  const manifest = JSON.parse(fs.readFileSync(path.join(procurementDir, 'manifest.json'), 'utf8')) as ProcurementManifest;
  const csvs = new Map(fs.readdirSync(procurementDir).filter(f => f.endsWith('.csv')).map(f => [f, fs.readFileSync(path.join(procurementDir, f))] as const));
  if (manifest.spec.edition !== codes.source.edition) throw new Error(`落札実績の仕様書の版が、manifest とコード表で違う: ${manifest.spec.edition} / ${codes.source.edition}`);
  return buildProcurement(csvs, manifest, { edition: codes.source.edition, ministries: codes.ministries, methods: codes.methods });
})() : null;

// 主要経費別・使途別のコードの名前。コード表のページごと（`code-tables-cli.ts` の出力）から、2 つの区分だけを取る
const codeTables: LifecycleCodeTables = (() => {
  const src = JSON.parse(fs.readFileSync(path.join(path.dirname(termsPath), 'mof-code-tables', 'code-tables.json'), 'utf8')) as { pages: { year: number; form: string; sections: { title: string; items: [string, string][] }[] }[] };
  const items = (p: (typeof src.pages)[number], title: string): [string, string][] => p.sections.find(s => s.title === title)?.items ?? [];
  return { pages: src.pages.map(p => ({ year: p.year, form: p.form, major: items(p, '主要経費別分類'), use: items(p, '使途別分類') })) };
})();
for (const form of ['11001', '12001']) if (!codeTables.pages.some(p => p.form === form && p.major.length > 0 && p.use.length > 0)) throw new Error(`コード表に、当初予算（${form}）の主要経費別・使途別が無い`);

const outputs: [string, Buffer][] = [
  ['trend/kou.json.gz', trend.uiGz],
  ['trend/jikou.json.gz', jikou.uiGz],
  ['trend/detail.json.gz', detail.uiGz],
  ['mof/kou.json.gz', mof.kouGz],
  ['mof/detail.json.gz', mof.detailGz],
  ['lifecycle/data.json.gz', gz(withColumns('lifecycle/data.json.gz', lifecycle))],
  ['lifecycle/jikou.json.gz', gz(withColumns('lifecycle/jikou.json.gz', lifecycleJikou.data))],
  ['lifecycle/moku.json.gz', gz(withColumns('lifecycle/moku.json.gz', lifecycleMoku.data))],
  ['lifecycle/codes.json.gz', gz(codeTables)],
  ...(rsBuilt ? [['rs/jigyo.json.gz', gz(withColumns('rs/jigyo.json.gz', rsBuilt))] as [string, Buffer]] : []),
  ...(procurementBuilt ? [
    ['procurement/meta.json.gz', gz(withColumns('procurement/meta.json.gz', procurementBuilt.meta))] as [string, Buffer],
    ...procurementBuilt.years.map(y => [`procurement/${y.year}.json.gz`, gz(withColumns('procurement/{年度}.json.gz', y))] as [string, Buffer]),
  ] : []),
];
for (const [name, bytes] of outputs) {
  fs.mkdirSync(path.dirname(path.join(outDir, name)), { recursive: true });
  fs.writeFileSync(path.join(outDir, name), bytes);
}

// 出典と利用条件: 取り込んだ書の機関と、機関ごとの利用規約のページ
type TermsDomain = { authority: string; status: string; url: string };
const terms = (JSON.parse(fs.readFileSync(termsPath, 'utf8')) as { domains: Record<string, TermsDomain> }).domains;
const manifest = JSON.parse(fs.readFileSync(path.join(dataset, 'manifest.json'), 'utf8')) as {
  version: string;
  summary: { files: number };
  sources: { domain: string }[];
};
const books = new Map<string, number>();
for (const s of manifest.sources) books.set(s.domain, (books.get(s.domain) ?? 0) + 1);
const authorities: SiteAboutAuthority[] = [...books]
  .map(([domain, n]) => {
    const t = terms[domain];
    if (!t) throw new Error(`terms.json にドメインが無い: ${domain}`);
    if (t.status !== 'pdl1.0' && t.status !== 'diet-courts') throw new Error(`公開できない状態のドメインが含まれる: ${domain} (${t.status})`);
    return { authority: t.authority, domain, status: t.status as SiteAboutAuthority['status'], termsUrl: t.url, books: n };
  })
  .sort((a, b) => b.books - a.books || a.domain.localeCompare(b.domain));
const portalTerms = (): TermsDomain => { const t = terms['p-portal.go.jp']; if (!t) throw new Error('terms.json に p-portal.go.jp が無い'); if (t.status !== 'gov-terms-2.0') throw new Error(`公開できない状態のドメイン: p-portal.go.jp (${t.status})`); return t; };
const rsTerms = (d: string): TermsDomain => { const t = terms[d]; if (!t) throw new Error(`terms.json に ${d} が無い`); if (t.status !== 'pdl1.0') throw new Error(`公開できない状態のドメイン: ${d} (${t.status})`); return t; };
const bb = terms['bb.mof.go.jp'];
if (!bb) throw new Error('terms.json に bb.mof.go.jp が無い');
const about: SiteAbout = {
  dataset: { version: manifest.version, books: manifest.sources.length, files: manifest.summary.files },
  authorities,
  budgetBook: { authority: '財務省 予算書・決算書データベース', domain: 'bb.mof.go.jp', termsUrl: bb.url },
  ...(procurementBuilt ? { procurement: { authority: portalTerms().authority, domain: 'p-portal.go.jp', termsUrl: portalTerms().url, rows: procurementBuilt.years.reduce((n, y) => n + y.rows.length, 0), years: procurementBuilt.years.map(y => y.year), retrievedAt: procurementBuilt.meta.retrievedAt } } : {}),
  ...(rsBuilt ? { rs: {
    authority: rsTerms('rssystem.go.jp').authority, domain: 'rssystem.go.jp', termsUrl: rsTerms('rssystem.go.jp').url, jigyo: rsBuilt.jigyo.length, years: rsBuilt.years,
    ...(rsBuilt.oldYears.length > 0 ? { old: { authority: rsTerms('gyoukaku.go.jp').authority, domain: 'gyoukaku.go.jp', termsUrl: rsTerms('gyoukaku.go.jp').url, years: rsBuilt.oldYears, oldOnly: rsBuilt.oldOnly.length } } : {}),
  } } : {}),
};
fs.writeFileSync(path.join(outDir, 'about.json'), JSON.stringify(about, null, 1) + '\n');

// データの目録。配る JSON（上の出力と about.json）を、すべて載せる。元の CSV（Releases のデータセット）の置き場は、`datasets/*/release.json` から
const catalogFiles = new Map<string, Buffer>([...outputs.map(([name, bytes]) => [name, bytes] as const), ['about.json', fs.readFileSync(path.join(outDir, 'about.json'))]]);
const releaseOf = (dir: string, name: string): { name: string; tag: string; asset: string; bytes: number; sha256: string } | null => {
  const f = path.join(path.dirname(termsPath), dir, 'release.json');
  if (!fs.existsSync(f)) return null;
  const r = JSON.parse(fs.readFileSync(f, 'utf8')) as { tag: string; asset: string; bytes: number; sha256: string };
  return { name, tag: r.tag, asset: r.asset, bytes: r.bytes, sha256: r.sha256 };
};
const catalog = buildDataCatalog({
  files: catalogFiles,
  releases: [releaseOf('reference-v0', '基準データ（概算要求書・予算書の CSV。公開分）'), releaseOf('mof-history-v0', '過去年度（FY2014〜FY2022 の予算書・決算書の CSV）'), releaseOf('rs-v0', '行政事業レビュー（RS）の CSV 3 ファイル'), releaseOf('gyoukaku-v0', '昔の行政事業レビュー（行革事務局の主要事項のデータベース 2014〜2023 年度版を RS の CSV の形にしたもの）'), releaseOf('p-portal-v0', '調達ポータルの落札実績の CSV（14 年度）')].filter(r => r !== null),
});
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(catalog, null, 1) + '\n');
console.log(`wrote ${outputs.length + 2} files to ${outDir}`);
console.log(`目: ${JSON.stringify(lifecycleMoku.stats)}`);
if (rsBuilt) console.log(`RS: 事業 ${rsBuilt.jigyo.length}（昔の DB にだけある ${rsBuilt.oldOnly.length}）、額 ${rsBuilt.amounts.length}（昔の年度 ${rsBuilt.oldRefs.length}）、項に結べた行 ${rsBuilt.links.length}、つなぎ ${JSON.stringify(rsLinkStats)}`);
if (procurementBuilt) console.log(`落札実績: ${procurementBuilt.years.length} 年度、${procurementBuilt.years.reduce((n, y) => n + y.rows.length, 0)} 行（${procurementBuilt.meta.specEdition}、取得 ${procurementBuilt.meta.retrievedAt}）`);
