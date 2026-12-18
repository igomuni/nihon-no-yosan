import { describe, expect, it } from 'vitest';
import type { LifecycleKou } from '@nihon-no-yosan/core';
import { buildRsJigyo, type GkSource, type RsSource } from './rs-jigyo.ts';
import type { RsLinkRow } from './rs-link.ts';

const ov = (o: Record<string, string>): Record<string, string> => ({ 予算事業ID: '1', 事業名: '研修事業', 府省庁: '内閣官房', '局・庁': '室', 主要経費: '', ...o });
// 2-1 の様式（2026-11-27 以降）: 合計の列に値があるのは、事業・年度の最初の行（会計区分は一般会計または特別会計）。0 は空欄
const sm = (o: Record<string, string>): Record<string, string> => ({
  予算事業ID: '1', 予算年度: '2025', 会計区分: '一般会計',
  '当初予算(一般会計・特別会計合計)': '100', '補正予算(一般会計・特別会計合計)': '', '前年度から繰越し(一般会計・特別会計合計)': '5', '予備費等(一般会計・特別会計合計)': '',
  '計(一般会計・特別会計歳出予算現額合計)': '105', '執行額(一般会計・特別会計合計)': '90', '翌年度要求額(一般会計・特別会計合計)': '120.0', ...o,
});
const BLANK = { '当初予算(一般会計・特別会計合計)': '', '前年度から繰越し(一般会計・特別会計合計)': '', '計(一般会計・特別会計歳出予算現額合計)': '', '執行額(一般会計・特別会計合計)': '', '翌年度要求額(一般会計・特別会計合計)': '' };
const lk = (o: Partial<RsLinkRow>): RsLinkRow => ({ id: '1', year: 2025, kind: '当初予算', status: 'linked', kouId: '2025:general:A', kou: '', moku: '庁費', mokuHit: true, yen: 60, ...o });
const src = (o: Partial<RsSource>): RsSource => ({ overview: [ov({})], summary: [], links: [], ...o });

describe('buildRsJigyo', () => {
  it('makes one 事業 per ID, and merges the 主要経費 of the rows that are split by it', () => {
    const d = buildRsJigyo([src({ overview: [ov({ 主要経費: '一般歳出' }), ov({ 主要経費: 'その他' }), ov({ 予算事業ID: '10', 事業名: '調査事業' }), ov({ 予算事業ID: '2', 事業名: '別の事業' })] })]);
    expect(d.jigyo).toEqual([['1', '研修事業', '内閣官房', '室', '一般歳出|その他'], ['2', '別の事業', '内閣官房', '室', ''], ['10', '調査事業', '内閣官房', '室', '']]);
  });

  it('stops when the rows of one ID differ in the 事業名', () => {
    expect(() => buildRsJigyo([src({ overview: [ov({}), ov({ 事業名: '違う名前' })] })])).toThrow('事業名');
  });

  it('reads the 合計 columns of the 2-1 as 円 (120.0 is 120), keeping a blank as null; 翌年度への繰越し is null when there is no next-year row', () => {
    const d = buildRsJigyo([src({ summary: [sm({}), sm({ 会計区分: '特別会計', 予算年度: '2025' })] })]);
    expect(d.amounts).toEqual([[0, 2025, 100, null, 5, null, 105, 90, null, 120]]);
    expect(d.years).toEqual([2025]);
  });

  it('derives 翌年度への繰越し from the 前年度から繰越し of the next year, and keeps null when the next year has none or a blank', () => {
    const d = buildRsJigyo([src({ summary: [
      sm({ 予算年度: '2024', '前年度から繰越し(一般会計・特別会計合計)': '3' }),
      sm({ 予算年度: '2025', '前年度から繰越し(一般会計・特別会計合計)': '40' }),
      sm({ 予算年度: '2026', '前年度から繰越し(一般会計・特別会計合計)': '' }),
    ] })]);
    expect(d.amounts.map(a => [a[1], a[8]])).toEqual([[2024, 40], [2025, null], [2026, null]]);
  });

  it('derives 翌年度への繰越し across editions, using the next-year row of the newest edition that has it', () => {
    const d = buildRsJigyo([
      src({ summary: [sm({ 予算年度: '2024' }), sm({ 予算年度: '2025', '前年度から繰越し(一般会計・特別会計合計)': '40' })] }),
      src({ summary: [sm({ 予算年度: '2025', '前年度から繰越し(一般会計・特別会計合計)': '45' }), sm({ 予算年度: '2026', '前年度から繰越し(一般会計・特別会計合計)': '9' })] }),
    ]);
    expect(d.amounts.map(a => [a[1], a[8]])).toEqual([[2024, 45], [2025, 9], [2026, null]]);
  });

  it('accepts several rows of one 事業・年度 that carry the same 合計, and stops when they differ', () => {
    expect(buildRsJigyo([src({ summary: [sm({}), sm({ 会計区分: '特別会計' })] })]).amounts).toHaveLength(1);
    expect(() => buildRsJigyo([src({ summary: [sm({}), sm({ 会計区分: '特別会計', '執行額(一般会計・特別会計合計)': '91' })] })])).toThrow('違う値');
  });

  it('keeps a 事業・年度 whose 合計 is all blank (as nulls), and skips a row without 予算年度', () => {
    const d = buildRsJigyo([src({ summary: [sm({ ...BLANK }), sm({ 予算年度: '', 会計区分: '', ...BLANK })] })]);
    expect(d.amounts).toEqual([[0, 2025, null, null, null, null, null, null, null, null]]);
    expect(() => buildRsJigyo([src({ summary: [sm({ 予算年度: '' })] })])).toThrow('予算年度が空');
  });

  it('stops on a value that is not an integer, on a 事業 that is not in the 1-2, and on a 2-1 in another layout', () => {
    expect(() => buildRsJigyo([src({ summary: [sm({ '当初予算(一般会計・特別会計合計)': '12.5' })] })])).toThrow('整数でない');
    expect(() => buildRsJigyo([src({ summary: [sm({ 予算事業ID: '9' })] })])).toThrow('1-2 に無い');
    expect(() => buildRsJigyo([src({ summary: [{ 予算事業ID: '1', 予算年度: '2025', 会計区分: '', '当初予算(合計)': '100' }] })])).toThrow('合計の列が無い');
  });

  it('keeps only the linked rows, pointing at the 項 by an index', () => {
    const d = buildRsJigyo([src({ links: [lk({}), lk({ moku: '旅費', kouId: '2025:general:B', yen: null }), lk({ status: 'noKou', kouId: '' }), lk({ status: 'ambiguous', kouId: '' })] })]);
    expect(d.kous).toEqual(['2025:general:A', '2025:general:B']);
    expect(d.links).toEqual([[0, 2025, 0, '庁費', '当初予算', 60, ''], [0, 2025, 1, '旅費', '当初予算', null, '']]);
  });

  describe('with several editions (old to new)', () => {
    it('takes the 事業名 and 局・庁 of the newest edition, and keeps a 事業 that only the old edition has', () => {
      const d = buildRsJigyo([src({ overview: [ov({ '局・庁': '旧局' }), ov({ 予算事業ID: '2', 事業名: '終わった事業' })] }), src({ overview: [ov({ '局・庁': '新局' })] })]);
      expect(d.jigyo).toEqual([['1', '研修事業', '内閣官房', '新局', ''], ['2', '終わった事業', '内閣官房', '室', '']]);
    });

    it('takes the amounts of each 事業・年度 from the newest edition that has the row, keeping the years only the old edition has', () => {
      const d = buildRsJigyo([
        src({ summary: [sm({ 予算年度: '2021' }), sm({ 予算年度: '2025', '執行額(一般会計・特別会計合計)': '' })] }),
        src({ summary: [sm({ 予算年度: '2025' }), sm({ 予算年度: '2026', '当初予算(一般会計・特別会計合計)': '7' })] }),
      ]);
      expect(d.amounts.map(a => [a[1], a[2], a[7]])).toEqual([[2021, 100, 90], [2025, 100, 90], [2026, 7, 90]]);
      expect(d.years).toEqual([2021, 2025, 2026]);
    });

    it('takes the links of each 事業・年度 from the newest edition that has a 2-2 row for it, even when that row is not linked', () => {
      const d = buildRsJigyo([
        src({ links: [lk({ year: 2024 }), lk({ year: 2025, moku: '旧' })] }),
        src({ links: [lk({ year: 2025, status: 'noKou', kouId: '' }), lk({ year: 2026, moku: '新', kouId: '2026:general:A' })] }),
      ]);
      expect(d.links.map(l => [l[1], l[3]])).toEqual([[2024, '庁費'], [2026, '新']]);
      expect(d.kous).toEqual(['2025:general:A', '2026:general:A']);
    });
  });

  it('adds FY2014〜2020 from the old review database: the newest report of each year, joined to the RS 事業 by certain links, and the rest as 昔のみ', () => {
    const M = 1_000_000;
    const g1 = (edition: number, sr: number, o: Record<string, string> = {}): Record<string, string> => ({ '旧DB:シート行': String(sr), 事業名: '研修事業', 府省庁: '内閣府', '局・庁': '室', 主要経費: '', 旧事業番号: `${edition}-府-${edition - 1 - 2000}-${sr}`, '旧DB:関連する過去の事業番号(前年度)': '', '旧DB:関連する過去の事業番号(前年度・欄)': '', ...o });
    const g2 = (sr: number, y: number, ini: number, o: Record<string, string> = {}): Record<string, string> => ({
      '旧DB:シート行': String(sr), 予算年度: String(y), '当初予算(一般会計・特別会計合計)': String(ini * M), '補正予算(一般会計・特別会計合計)': '', '前年度から繰越し(一般会計・特別会計合計)': '',
      '予備費等(一般会計・特別会計合計)': '', '計(一般会計・特別会計歳出予算現額合計)': String(ini * M), '執行額(一般会計・特別会計合計)': '', '翌年度要求額(一般会計・特別会計合計)': '', '旧DB:翌年度へ繰越し': '', ...o,
    });
    const gk: GkSource[] = [
      { edition: 2021, overview: [g1(2021, 2), g1(2021, 3, { 事業名: '終わった事業' })], summary: [g2(2, 2019, 1), g2(2, 2020, 2, { '執行額(一般会計・特別会計合計)': String(1 * M) }), g2(2, 2021, 3, { '翌年度要求額(一般会計・特別会計合計)': String(4 * M) }), g2(3, 2020, 7)] },
      { edition: 2022, overview: [g1(2022, 2, { '旧DB:関連する過去の事業番号(前年度・欄)': '府|20|2|' })], summary: [g2(2, 2020, 2, { '執行額(一般会計・特別会計合計)': String(1.5 * M) }), g2(2, 2021, 3), g2(2, 2022, 3)] },
      { edition: 2023, overview: [g1(2023, 2, { '旧DB:関連する過去の事業番号(前年度・欄)': '府|21|2|' })], summary: [g2(2, 2021, 3), g2(2, 2022, 3), g2(2, 2023, 3)] },
    ];
    const rsSummary = [2021, 2022, 2023].map(y => sm({ 予算年度: String(y), 政策所管府省庁: '内閣府', 事業名: '研修事業', '当初予算(一般会計・特別会計合計)': String(3 * M) }));
    const d = buildRsJigyo([src({ overview: [ov({ 府省庁: '内閣府' })], summary: rsSummary })], gk);
    expect(d.jigyo.map(j => j[0])).toEqual(['1', '旧2021-内閣府-2021-府-20-3']);
    expect(d.oldOnly).toEqual([1]);
    expect(d.oldYears).toEqual([2019, 2020]);
    // 2020 は 2022 年度版（新しい報告）の執行額。2019 は 2021 年度版にだけある
    expect(d.amounts.filter(a => a[1] <= 2020).map(a => [a[0], a[1], a[2], a[7]])).toEqual([[0, 2019, 1 * M, null], [0, 2020, 2 * M, 1.5 * M], [1, 2020, 7 * M, null]]);
    expect(d.oldRefs).toEqual([[0, 2019, 2021, '2021-府-20-2', '', ''], [0, 2020, 2022, '2022-府-21-2', '', ''], [1, 2020, 2021, '2021-府-20-3', '', '']]);
    expect(d.lineage?.seriesOf.get('2021|2')).toBe('RS:1');
    expect(d.accounts).toEqual([]);
    // RS の 2021〜2023 年度: RS の 2-2 で項に結べない事業・年度だけ、系列の昔の DB の版の予算内訳で結ぶ（2022 年度は RS の行があるので使わない）
    const bud = (y: number, moku: string, kouName = ''): Record<string, string> => ({ '旧DB:シート行': '2', 予算年度: String(y), 予算種別: '当初予算', 目: moku, 項: kouName, '予算額(歳出予算項目ごと)': '5' });
    const gk3 = gk.map(e => ({ ...e, overview: e.overview.map(r => ({ ...r, '旧DB:会計区分': '一般会計' })), budget: e.edition === 2023 ? [bud(2023, '庁費', '内閣府共通費')] : e.edition === 2022 ? [bud(2022, '庁費')] : [] }));
    const kz = (year: number): { id: string; year: number; account: 'general'; ministry: string; org: string; specialAccount: string; subAccount: string; code: string; name: string; seenIn: ['budget'] } => ({ id: `K${year}`, year, account: 'general', ministry: '内閣府', org: '内閣本府', specialAccount: '', subAccount: '', code: '', name: '内閣府共通費', seenIn: ['budget'] });
    const book = { kous: [kz(2022), kz(2023)], moku: [['K2022', '庁費', 1], ['K2023', '庁費', 1]] as const };
    const d3 = buildRsJigyo([src({ overview: [ov({ 府省庁: '内閣府' })], summary: rsSummary, links: [lk({ year: 2022, kouId: 'K2022' })] })], gk3, book);
    expect(d3.links.filter(l => l[1] >= 2021).map(l => [l[1], d3.kous[l[2]], l[6]])).toEqual([[2022, 'K2022', ''], [2023, 'K2023', 'kou']]);
    expect(d3.oldLink?.stats.rsYears[2022]).toEqual({ total: 1, rsLinked: 1, withReport: 0, linked: 0 });
    expect(d3.oldLink?.stats.rsYears[2023]).toEqual({ total: 1, rsLinked: 0, withReport: 1, linked: 1 });
    // 昔のみの事業で、事業名が「経理」で終わるもの（特別会計の経理の行）に印を付ける
    const gk2 = gk.map(e => (e.edition === 2021 ? { ...e, overview: [e.overview[0]!, g1(2021, 3, { 事業名: '国債整理基金の経理' })] } : e));
    expect(buildRsJigyo([src({ overview: [ov({ 府省庁: '内閣府' })], summary: rsSummary })], gk2).accounts).toEqual([1]);
  });
  it('links the 予算内訳 of an old year to the 予算書 項 by 目名, using the report of that year in the same series, and lists what it cannot decide', () => {
    const M = 1_000_000;
    const g1 = (edition: number, o: Record<string, string> = {}): Record<string, string> => ({ '旧DB:シート行': '2', 事業名: '研修事業', 府省庁: '内閣府', '局・庁': '室', 主要経費: '', 旧事業番号: edition >= 2021 ? `${edition}-府-${edition - 1 - 2000}-2` : '5', '旧DB:会計区分': '一般会計', '旧DB:関連する過去の事業番号(前年度)': '', '旧DB:関連する過去の事業番号(前年度・欄)': '', ...o });
    const g2 = (y: number): Record<string, string> => ({
      '旧DB:シート行': '2', 予算年度: String(y), '当初予算(一般会計・特別会計合計)': String(3 * M), '補正予算(一般会計・特別会計合計)': '', '前年度から繰越し(一般会計・特別会計合計)': '',
      '予備費等(一般会計・特別会計合計)': '', '計(一般会計・特別会計歳出予算現額合計)': String(3 * M), '執行額(一般会計・特別会計合計)': '', '翌年度要求額(一般会計・特別会計合計)': '', '旧DB:翌年度へ繰越し': '',
    });
    const b = (moku: string, yen: number): Record<string, string> => ({ '旧DB:シート行': '2', 予算年度: '2020', 予算種別: '当初予算', 目: moku, '予算額(歳出予算項目ごと)': String(yen) });
    const gk: GkSource[] = [
      { edition: 2020, overview: [g1(2020)], summary: [g2(2019), g2(2020)], budget: [b('調査委託費', 2 * M), b('職員旅費', 1 * M)] },
      { edition: 2021, overview: [g1(2021, { '旧DB:関連する過去の事業番号(前年度・欄)': '内閣府||5|' })], summary: [g2(2020), g2(2021)], budget: [] },
    ];
    const kou = (o: Partial<LifecycleKou>): LifecycleKou => ({ id: '', year: 2020, account: 'general', ministry: '内閣府', org: '内閣本府', specialAccount: '', subAccount: '', code: '', name: '', seenIn: ['budget'], ...o });
    const book = { kous: [kou({ id: 'A', name: '調査費' }), kou({ id: 'B', name: '共通費' }), kou({ id: 'C', name: '事業費' })], moku: [['A', '調査委託費', 5000], ['B', '職員旅費', 100], ['C', '職員旅費', 100]] as const };
    const d = buildRsJigyo([src({ overview: [ov({ 府省庁: '内閣府' })] })], gk, book);
    // 2020 年度の額は 2021 年度版から。予算内訳は同じ系列の 2020 年度版の行
    expect(d.links).toEqual([[1, 2020, 0, '調査委託費', '当初予算', 2 * M, 'moku']]); // 昔のみの事業（RS の 2-1 に無い）
    expect(d.kous).toEqual(['A']);
    expect(d.oldLink?.rows.map(r => [r.moku, r.status, r.candidates])).toEqual([['調査委託費', 'moku', ['A']], ['職員旅費', 'ambiguous', ['B', 'C']]]);
    expect(d.oldLink?.stats.jigyo[2020]).toEqual({ total: 1, withRows: 1, linked: 1, noReport: 0 });
    // 2019 年度は 2020 年度版の額。系列に 2019 年度版の行が無い（予算内訳が無い）
    expect(d.oldLink?.stats.jigyo[2019]).toEqual({ total: 1, withRows: 0, linked: 0, noReport: 1 });
  });
});
