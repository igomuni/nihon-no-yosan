/**
 * デジタル庁「特定移行支援システム一覧」と、総務省の団体コード表（どちらも Excel）から、自治体の標準化の全国の表を作る。仕様: docs/guides/local-gov-standardization.md
 *
 * 使い方: node packages/pipeline/src/build/local-gov-standardization-cli.ts data/download datasets/local-gov-standardization
 *
 * - 入力は `inputs.json`（URL・SHA-256・国の公表の数）に書いたファイル。SHA-256 か、公表の数（団体・システム）と合わなければ止まる
 * - 出力（UTF-8、改行 LF、git に入れる）: `municipalities.csv`・`systems.csv`・`remaining-systems.csv`
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildLocalGovs, readCodeTable, readSupportList, renderCsv, STANDARD_SYSTEMS } from '@nihon-no-yosan/core';
import { readSheet } from '../gyoukaku/xlsx.ts';

interface Source {
  file: string;
  sheet: string;
  sha256: string;
}
interface Input extends Source {
  asOf: string;
  published: { municipalities: number; systems: number };
}

const [rawDir, outDir] = process.argv.slice(2);
if (!rawDir || !outDir) throw new Error('usage: local-gov-standardization-cli.ts <rawDir> <outDir>');
const { inputs, codeTable, coreCities } = JSON.parse(fs.readFileSync(path.join(outDir, 'inputs.json'), 'utf8')) as {
  inputs: Input[];
  codeTable: Source & { excluded: { codes: string[] }; municipalities: number };
  coreCities: { codes: string[] };
};
const readRows = ({ file, sheet, sha256 }: Source): string[][] => {
  const buf = fs.readFileSync(path.join(rawDir, file));
  if (createHash('sha256').update(buf).digest('hex') !== sha256) throw new Error(`${file} が記録と違う`);
  return readSheet(buf, sheet).map(r => r.cells);
};

const lists = inputs.map(input => {
  const rows = readSupportList(readRows(input));
  const systems = rows.reduce((n, r) => n + r.systems.length, 0);
  if (rows.length !== input.published.municipalities || systems !== input.published.systems) throw new Error(`${input.file}: ${rows.length} 団体・${systems} システムで、国の公表の数と違う`);
  console.log(`${input.asOf}: ${rows.length} 団体・${systems} システム`);
  return { asOf: input.asOf, rows };
});

const govs = buildLocalGovs(readCodeTable(readRows(codeTable), codeTable.excluded.codes), lists.map(l => l.rows), coreCities.codes);
if (govs.length !== codeTable.municipalities) throw new Error(`団体が ${govs.length} で、${codeTable.municipalities} と違う`);

const write = (name: string, header: string[], body: string[][]): void => {
  fs.writeFileSync(path.join(outDir, name), renderCsv(header, body));
  console.log(`${name}: ${body.length} 行`);
};
const byCode = <T extends { code: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => (a.code < b.code ? -1 : 1));
write('municipalities.csv', ['団体コード', '都道府県', '団体名', '区分'], govs.map(g => [g.code, g.prefecture, g.name, g.kind]));
write('systems.csv', ['業務番号', '業務名'], STANDARD_SYSTEMS.map((s, i) => [String(i + 1).padStart(2, '0'), s]));
write('remaining-systems.csv', ['時点', '団体コード', '業務番号'], lists.flatMap(l => byCode(l.rows).flatMap(r => r.systems.map(s => [l.asOf, r.code, s]))));
