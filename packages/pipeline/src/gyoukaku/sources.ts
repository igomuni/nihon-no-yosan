/**
 * 行革事務局「主要事項のデータベース」の元ファイル（2014〜2023 年度版）と、事業シートの名前。仕様: docs/guides/gyoukaku.md
 *
 * ファイルは https://www.gyoukaku.go.jp/review/database/ の各年度のページから取る（git には入れない）。
 * 2022・2023 年度版は zip の中に xlsx がある。セグメントシート（2017 年度版から）は読まない。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSheet, zipFile, type SheetRow } from './xlsx.ts';

export interface GkSource {
  /** 版の年度（見出しの「◯年度要求」の前年度と一致するか、読むときに確かめる） */
  year: number;
  /** 取ってきたファイルの名前 */
  file: string;
  /** zip の中の xlsx のパス（zip でなければ無し） */
  inner?: string;
  /** 事業シートの名前 */
  sheet: string;
  /** 取得元の URL */
  url: string;
}

const BASE = 'https://www.gyoukaku.go.jp/review/database';

export const GK_SOURCES: readonly GkSource[] = [
  { year: 2014, file: 'database2014.xlsx', sheet: 'データベース', url: `${BASE}/H26/database2014.xlsx` },
  { year: 2015, file: 'database2015.xlsx', sheet: 'Sheet1', url: `${BASE}/H27/database2015.xlsx` },
  { year: 2016, file: 'database2016.xlsx', sheet: 'Sheet1', url: `${BASE}/H28/database2016.xlsx` },
  { year: 2017, file: 'database2017.xlsx', sheet: 'H29行政事業レビューシート', url: `${BASE}/H29/database2017.xlsx` },
  { year: 2018, file: 'database2018_220427.xlsx', sheet: '事業レビューシート', url: `${BASE}/H30/database2018_220427.xlsx` },
  { year: 2019, file: 'database2019_220427.xlsx', sheet: '事業レビューシート', url: `${BASE}/R01/database2019_220427.xlsx` },
  { year: 2020, file: 'database_220427.xlsx', sheet: 'レビューシート', url: `${BASE}/R02/database_220427.xlsx` },
  { year: 2021, file: 'database220524.xlsx', sheet: 'レビューシート', url: `${BASE}/R03/database220524.xlsx` },
  { year: 2022, file: 'database240502.zip', inner: 'database240502.xlsx', sheet: 'レビューシート', url: `${BASE}/R04/database240502.zip` },
  { year: 2023, file: 'database240918.zip', inner: 'database240918/database240918.xlsx', sheet: 'レビューシート', url: `${BASE}/database240918.zip` },
];

/** 元ファイルの事業シートを読む（1 行目が見出し） */
export function readGkSheet(rawDir: string, src: GkSource): { headers: string[]; rows: SheetRow[] } {
  const buf = readFileSync(join(rawDir, src.file));
  const xlsx = src.inner ? zipFile(buf, src.inner) : buf;
  const [head, ...rows] = readSheet(xlsx, src.sheet);
  if (!head || head.row !== 1) throw new Error(`${src.file}: 1 行目の見出しが無い`);
  return { headers: head.cells, rows };
}
