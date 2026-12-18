/**
 * xlsx（と、xlsx を入れた zip）を読む、最小の読み取り。仕様: docs/guides/gyoukaku.md
 *
 * 行革事務局の「主要事項のデータベース」（1 シート = 1 行 1 事業、見出し 1 行）を読むためのもの。
 * 書式・数式・結合セルは見ない。セルの値は、Excel が保存した文字のまま（数は `<v>` の文字列。丸めない）。
 */
import { inflateRawSync } from 'node:zlib';

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** zip の中央ディレクトリを読む（zip64 は扱わない。4 GB 未満のファイルだけ） */
export function readZipEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip の終端（EOCD）が見つからない');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`zip の中央ディレクトリが壊れている（${p}）`);
    const flags = buf.readUInt16LE(p + 8);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
    entries.push({
      name: flags & 0x800 ? nameBytes.toString('utf8') : nameBytes.toString('latin1'),
      method: buf.readUInt16LE(p + 10),
      compressedSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      localOffset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** zip の 1 項目を取り出す（無圧縮と deflate だけ） */
export function zipEntryData(buf: Buffer, e: ZipEntry): Buffer {
  const p = e.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error(`zip のローカルヘッダが壊れている（${e.name}）`);
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + e.compressedSize);
  const data = e.method === 0 ? Buffer.from(raw) : e.method === 8 ? inflateRawSync(raw) : null;
  if (!data) throw new Error(`zip の圧縮方式 ${e.method} は扱わない（${e.name}）`);
  if (data.length !== e.size) throw new Error(`zip の展開後の大きさが合わない（${e.name}: ${data.length} ≠ ${e.size}）`);
  return data;
}

/** zip の中の名前で 1 項目を取り出す */
export function zipFile(buf: Buffer, name: string): Buffer {
  const e = readZipEntries(buf).find(x => x.name === name);
  if (!e) throw new Error(`zip に ${name} がない`);
  return zipEntryData(buf, e);
}

/** XML の文字参照と、OOXML の `_xHHHH_`（制御文字などの書き方）を戻す */
export function decodeXmlText(s: string): string {
  return s
    .replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_m, ent: string) => {
      switch (ent) {
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'amp':
          return '&';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default:
          return String.fromCodePoint(ent[1] === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10));
      }
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** `<si>` の中の文字（ふりがな `<rPh>` を除く、`<t>` の連結） */
function siText(si: string): string {
  const body = si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += decodeXmlText(m[1] ?? '');
  return out;
}

/** 共有文字列（sharedStrings.xml） */
export function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) out.push(m[1] === undefined ? '' : siText(m[1]));
  return out;
}

/** 列の文字（A, AB, ...）を 0 始まりの番号にする */
export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** シートの 1 行（行番号は Excel の 1 始まり。cells は列番号 0 始まりの疎な配列を、詰めた配列にしたもの） */
export interface SheetRow {
  row: number;
  cells: string[];
  /** 表示形式がパーセント（Excel が 0.795 を「79.5%」と表示する）の、数のセルの列番号 */
  percentCols: number[];
}

/**
 * 表示形式がパーセントのセル書式（cellXfs の番号）。組み込みの 9（0%）・10（0.00%）と、書式の文字に引用符の外の `%` があるもの。
 * 率の列は、同じ列でも 79.5 と書いたセルと、0.795 を % 表示にしたセルが混ざるので、セルごとに見分ける
 */
export function percentStyles(stylesXml: string): Set<number> {
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = /\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1];
    const code = /\bformatCode="([^"]*)"/.exec(m[1]!)?.[1];
    if (id && code !== undefined) custom.set(Number(id), decodeXmlText(code));
  }
  const isPercent = (id: number): boolean => {
    if (id === 9 || id === 10) return true;
    const code = custom.get(id);
    return code !== undefined && /%/.test(code.replace(/"[^"]*"/g, '').replace(/\\./g, ''));
  };
  const out = new Set<number>();
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? '';
  let i = 0;
  for (const m of xfs.matchAll(/<xf\b([^>]*?)(?:\/>|>)/g)) {
    const id = Number(/\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1] ?? '0');
    if (isPercent(id)) out.add(i);
    i++;
  }
  return out;
}

/** シートの XML を行にする。セルの値: 共有文字列・インライン文字列・数式の文字列は文字、真偽は TRUE/FALSE、数は `<v>` の文字のまま */
export function parseSheet(xml: string, shared: readonly string[], percentXf: ReadonlySet<number> = new Set()): SheetRow[] {
  const rows: SheetRow[] = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  for (const rm of xml.matchAll(rowRe)) {
    const rAttr = /\br="(\d+)"/.exec(rm[1] ?? '');
    const rowNo = rAttr ? Number(rAttr[1]) : rows.length + 1;
    const cells: string[] = [];
    const percentCols: number[] = [];
    let next = 0;
    for (const cm of (rm[2] ?? '').matchAll(cellRe)) {
      const attrs = cm[1] ?? '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
      const col = ref ? columnIndex(ref[1]!) : next;
      next = col + 1;
      const t = /\bt="(\w+)"/.exec(attrs)?.[1] ?? 'n';
      const inner = cm[2] ?? '';
      let value: string;
      if (t === 'inlineStr') {
        const is = /<is>([\s\S]*?)<\/is>/.exec(inner);
        value = is ? siText(is[1]!) : '';
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
        const raw = v ? decodeXmlText(v[1]!) : '';
        if (raw === '') value = '';
        else if (t === 's') {
          const s = shared[Number(raw)];
          if (s === undefined) throw new Error(`共有文字列の番号 ${raw} が範囲外（行 ${rowNo}）`);
          value = s;
        } else if (t === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
        else {
          value = raw;
          if (t === 'n' && percentXf.size > 0) {
            const st = /\bs="(\d+)"/.exec(attrs)?.[1];
            if (st !== undefined && percentXf.has(Number(st))) percentCols.push(col);
          }
        }
      }
      while (cells.length < col) cells.push('');
      cells[col] = value;
    }
    rows.push({ row: rowNo, cells, percentCols });
  }
  return rows;
}

/** ブックのシート名と、シートの XML のパス */
export function workbookSheets(xlsx: Buffer): { name: string; path: string }[] {
  const wb = zipFile(xlsx, 'xl/workbook.xml').toString('utf8');
  const rels = zipFile(xlsx, 'xl/_rels/workbook.xml.rels').toString('utf8');
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[1]!)?.[1];
    const t = /\bTarget="([^"]+)"/.exec(m[1]!)?.[1];
    if (id && t) target.set(id, t.startsWith('/') ? t.slice(1) : `xl/${t}`);
  }
  const out: { name: string; path: string }[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[1]!)?.[1];
    const rid = /\br:id="([^"]+)"/.exec(m[1]!)?.[1];
    const path = rid ? target.get(rid) : undefined;
    if (name !== undefined && path) out.push({ name: decodeXmlText(name), path });
  }
  return out;
}

/** xlsx の 1 シートを読む */
export function readSheet(xlsx: Buffer, sheetName: string): SheetRow[] {
  const sheet = workbookSheets(xlsx).find(s => s.name === sheetName);
  if (!sheet) throw new Error(`シート ${sheetName} がない`);
  const names = new Set(readZipEntries(xlsx).map(e => e.name));
  const shared = names.has('xl/sharedStrings.xml') ? parseSharedStrings(zipFile(xlsx, 'xl/sharedStrings.xml').toString('utf8')) : [];
  const pct = names.has('xl/styles.xml') ? percentStyles(zipFile(xlsx, 'xl/styles.xml').toString('utf8')) : new Set<number>();
  return parseSheet(zipFile(xlsx, sheet.path).toString('utf8'), shared, pct);
}
