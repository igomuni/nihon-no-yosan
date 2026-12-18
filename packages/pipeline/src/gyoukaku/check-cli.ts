/**
 * 変換した旧 DB の表（`convert-cli.ts` の出力）を数える。旧パイプラインの報告や元データと比べるための数を出す。仕様: docs/guides/gyoukaku.md
 *
 * 使い方: node --max-old-space-size=6144 packages/pipeline/src/gyoukaku/check-cli.ts <出力ディレクトリ> <結果のディレクトリ>
 *
 * - `checks.json`: 版ごとの事業数、表ごとの行数、2-1 の当初予算の合計、5-1 の件数と金額の合計（全部・支出先名のある行・支出先名があり大文字のブロックの行）
 * - `large-amounts.csv`: 大きな金額の行（2-1 の当初予算が 10 兆円以上、5-1 の金額が 1 兆円以上）。5-1 は、同じ事業の 2-1 の額（当初予算・執行額の、どの年度でも）の
 *   最大の 10 倍を超えるかを `exceedsBudget10x` に書く。単位の書き間違いを探すための一覧で、値は直さない
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GK_SOURCES } from './sources.ts';
import { GK_TABLE_KEYS, GK_TABLE_NAMES, readRsCsv, renderCsv, type GkTableKey, type Rec } from '@nihon-no-yosan/core';

const [outDir, resultDir] = process.argv.slice(2);
if (!outDir || !resultDir) throw new Error('usage: check-cli.ts <outDir> <resultDir>');
const file = (k: GkTableKey, year: number): string => path.join(outDir, String(year), `${k}_旧DB_${year}_${GK_TABLE_NAMES[k]}.csv`);
const read = (k: GkTableKey, year: number): Rec[] => readRsCsv(fs.readFileSync(file(k, year), 'utf8'));
const yen = (s: string | undefined): bigint => (s ? BigInt(s) : 0n);
const cho = (v: bigint): string => (Number(v / 10n ** 8n) / 1e4).toFixed(4); // 兆円（小数 4 桁）
const INIT = '当初予算(一般会計・特別会計合計)';
const EXEC = '執行額(一般会計・特別会計合計)';

const checks: Record<string, unknown> = {};
const large: string[][] = [];
for (const { year } of GK_SOURCES) {
  const t = Object.fromEntries(GK_TABLE_KEYS.map(k => [k, read(k, year)])) as Record<GkTableKey, Rec[]>;
  const maxBudget = new Map<string, bigint>();
  for (const r of t['2-1']) {
    const id = r['旧DB:シート行'] ?? '';
    for (const v of [yen(r[INIT]), yen(r[EXEC])]) if (v > (maxBudget.get(id) ?? 0n)) maxBudget.set(id, v);
    if (r['予算年度'] === String(year) && yen(r[INIT]) >= 10n ** 13n) large.push([String(year), '2-1', id, r['府省庁'] ?? '', r['事業名'] ?? '', '', r[INIT] ?? '', '']);
  }
  const s51 = (sel: (r: Rec) => boolean): { rows: number; amountTrillionYen: string } => {
    const rs = t['5-1'].filter(sel);
    return { rows: rs.length, amountTrillionYen: cho(rs.reduce((a, r) => a + yen(r['金額']), 0n)) };
  };
  for (const r of t['5-1']) {
    if (yen(r['金額']) < 10n ** 12n) continue;
    const m = maxBudget.get(r['旧DB:シート行'] ?? '') ?? 0n;
    large.push([String(year), '5-1', r['旧DB:シート行'] ?? '', r['府省庁'] ?? '', r['事業名'] ?? '', r['支出先名'] ?? '', r['金額'] ?? '', yen(r['金額']) > m * 10n ? 'TRUE' : 'FALSE']);
  }
  checks[String(year)] = {
    projects: t['1-2'].length,
    rows: Object.fromEntries(GK_TABLE_KEYS.map(k => [k, t[k].length])),
    initialBudgetTrillionYen: cho(t['2-1'].filter(r => r['予算年度'] === String(year)).reduce((a, r) => a + yen(r[INIT]), 0n)),
    spend51: {
      all: s51(() => true),
      named: s51(r => (r['支出先名'] ?? '') !== ''),
      namedUpperBlock: s51(r => (r['支出先名'] ?? '') !== '' && /^[A-Z]/u.test(r['支出先ブロック番号'] ?? '')),
    },
  };
}
fs.mkdirSync(resultDir, { recursive: true });
fs.writeFileSync(path.join(resultDir, 'checks.json'), JSON.stringify(checks, null, 1) + '\n');
fs.writeFileSync(path.join(resultDir, 'large-amounts.csv'), '\uFEFF' + renderCsv(['year', 'table', 'sheetRow', 'ministry', 'project', 'payee', 'yen', 'exceedsBudget10x'], large));
console.log(`checks.json、large-amounts.csv（${large.length} 行）`);
