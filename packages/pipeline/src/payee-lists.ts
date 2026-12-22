/** 支出先の名前の判定に使う一覧（`datasets/payee-names/`）を読む。中身と作り方は datasets/payee-names/README.md */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readRsCsv, type MaskedPlace, type PayeeNameLists } from '@nihon-no-yosan/core';

const DEFAULT_DIR = path.resolve(import.meta.dirname, '../../../datasets/payee-names');

function readColumn(file: string, columns: readonly string[]): string[][] {
  const rows = readRsCsv(fs.readFileSync(file, 'utf8')).map(r => columns.map(c => (r[c] ?? '').trim()));
  if (rows.length === 0 || rows.some(r => r.includes(''))) throw new Error(`${file} が空か、空の欄がある`);
  return rows;
}

export function readPayeeNameLists(dir: string = DEFAULT_DIR): PayeeNameLists {
  const municipalities = new Set<string>();
  for (const [pref = '', name = ''] of readColumn(path.join(dir, 'municipalities.csv'), ['都道府県', '市区町村'])) municipalities.add(name).add(pref + name);
  const maskedPlaces = readRsCsv(fs.readFileSync(path.join(dir, 'masked-places.csv'), 'utf8')).map((r): MaskedPlace => {
    const column = r['列'] ?? '';
    if (column !== '支出先名' && column !== '自由記述' && column !== '所在地') throw new Error(`masked-places.csv の「列」が違う: ${column}`);
    return { column, corp: (r['法人番号'] ?? '').trim(), masked: r['伏せたあとの文'] ?? '' };
  });
  if (maskedPlaces.length === 0) throw new Error('masked-places.csv が空');
  return { municipalities, reviewed: new Set(readColumn(path.join(dir, 'non-personal-names.csv'), ['名前']).map(([n = '']) => n)), maskedPlaces };
}
