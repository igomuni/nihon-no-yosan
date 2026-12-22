import { describe, expect, it } from 'vitest';
import { gkLineage, gkOwnKey, gkSplitMergedNumber, gkPrevKeys, linkGkEditions, linkGkToRs, type GkLineageRow, type GkRsInfo } from './gyoukaku-lineage.ts';

const M = 1_000_000;
const row = (o: Partial<GkLineageRow> & Pick<GkLineageRow, 'edition' | 'sheetRow'>): GkLineageRow => ({ ministry: '内閣府', name: '研修事業', number: '1', prevText: '', prevParts: '', initial: new Map(), others: new Map(), ...o });
const ini = (pairs: [number, number | null][]): Map<number, number | null> => new Map(pairs);
const rs = (id: string, name: string, initial: [number, number][]): GkRsInfo => ({ id, ministry: '内閣府', name, initial: new Map(initial.map(([y, v]) => [y, new Set([v])])), others: new Map() });

describe('gkOwnKey', () => {
  it('版ごとの番号の書き方を、[府省庁, 番号1, 番号2, 番号3] にそろえる（番号3 の 0 は空）', () => {
    expect(gkOwnKey({ edition: 2014, ministry: '内閣府', number: '0069-01' })).toEqual(['内閣府', '', '0069-01', '']);
    expect(gkOwnKey({ edition: 2018, ministry: '内閣府', number: '新30-1-0' })).toEqual(['内閣府', '新30', '1', '']);
    expect(gkOwnKey({ edition: 2018, ministry: '内閣府', number: '36-1' })).toEqual(['内閣府', '', '36', '1']);
    expect(gkOwnKey({ edition: 2022, ministry: '内閣府', number: '2022-府-21-15' })).toEqual(['内閣府', '21', '15', '']);
    expect(gkOwnKey({ edition: 2023, ministry: '内閣府', number: '2023-府-新23-4-1' })).toEqual(['内閣府', '新23', '4', '1']);
  });
});

describe('gkPrevKeys', () => {
  it('1 つのセルの書き方（区切り・括弧の府省名・新規の番号）と、欄の書き方（略称の府省名・前の 0）を読む', () => {
    const short = new Map([['府', '内閣府']]);
    expect(gkPrevKeys({ ministry: '内閣府', prevText: '12、新27-0003\n総務省(5)', prevParts: '' }, short).keys).toEqual([['内閣府', '', '12', ''], ['内閣府', '新27', '3', ''], ['総務省', '', '5', '']]);
    expect(gkPrevKeys({ ministry: '内閣府', prevText: '', prevParts: '府|21|0015|0\n||-|' }, short).keys).toEqual([['内閣府', '21', '15', '']]);
    expect(gkPrevKeys({ ministry: '内閣府', prevText: '新規', prevParts: '' }, short)).toEqual({ keys: [], saidNew: true });
  });
});

describe('gkSplitMergedNumber', () => {
  it('くっついた番号を、前の版にある番号で、切れ端の最も少ない分け方が 1 つのときだけ分ける', () => {
    const has = (ns: number[]) => (n: string) => ns.includes(Number(n));
    expect(gkSplitMergedNumber('2780280', has([277, 278, 279, 280]))).toEqual(['278', '280']); // 4 桁に 0 を詰めた形
    expect(gkSplitMergedNumber('553613620', has([553, 613, 620]))).toEqual(['553', '613', '620']); // 3 桁の形
    expect(gkSplitMergedNumber('7200730074', has([72, 73, 74]))).toEqual(['72', '73', '74']);
    expect(gkSplitMergedNumber('2280229236', has([228, 229, 236]))).toEqual(['228', '229', '236']);
    expect(gkSplitMergedNumber('121212', has([12, 121, 212]))).toEqual(['121', '212']); // 12|12|12 より切れ端が少ない
    expect(gkSplitMergedNumber('123123', has([23, 123, 1231]))).toBeNull(); // 123|123 と 1231|23 の 2 通り
    expect(gkSplitMergedNumber('12345', has([12, 345]))).toBeNull(); // 5 桁以下は分けない
    expect(gkSplitMergedNumber('2780280', has([]))).toBeNull();
  });
});

describe('linkGkEditions', () => {
  it('前年度の番号の行は、名前か当初予算が合えば確か。合わなければ前身・関連。番号が無くても、当初予算が 2 年以上合う 1 行なら確か、名前だけなら推測', () => {
    const rows = [
      row({ edition: 2015, sheetRow: 2, number: '1', initial: ini([[2014, 10 * M], [2015, 11 * M]]) }),
      row({ edition: 2015, sheetRow: 3, number: '2', name: '調査', initial: ini([[2014, 5 * M]]) }),
      row({ edition: 2015, sheetRow: 4, number: '3', name: '広報', initial: ini([[2014, 7 * M], [2015, 8 * M]]) }),
      row({ edition: 2015, sheetRow: 5, number: '4', name: '統計' }),
      row({ edition: 2016, sheetRow: 2, number: '1', name: '研修事業（改）', prevText: '1', initial: ini([[2015, 11.4 * M], [2016, 12 * M]]) }),
      row({ edition: 2016, sheetRow: 3, number: '2', name: '別の名前', prevText: '2', initial: ini([[2014, 9 * M]]) }),
      row({ edition: 2016, sheetRow: 4, number: '3', name: '広報の事業', initial: ini([[2014, 7 * M], [2015, 8 * M]]) }),
      row({ edition: 2016, sheetRow: 5, number: '9', name: '統計' }),
    ];
    const { links } = linkGkEditions(rows);
    expect(links.map(l => [l.sheetRow, l.prevSheetRow, l.strength, l.method])).toEqual([
      [2, 2, 'certain', '明示（名前か金額も合う）'],
      [3, 3, 'related', '明示のみ（名前も金額も違う。前身・関連の事業の可能性）'],
      [4, 4, 'certain', '金額一致'],
      [5, 5, 'guess', '名前一致のみ（推測）'],
    ]);
  });
  it('後ろの版につながらない行を、別の府省の行と、両方にある年度の当初予算が 2 年以上合い、名前が合うか 1,000 億円以上なら結ぶ', () => {
    const B = 1_000_000_000_000;
    const rows = [
      row({ edition: 2015, sheetRow: 2, ministry: '厚生労働省', number: '676', name: '子どものための金銭の給付交付金', initial: ini([[2013, 1.43 * B], [2014, 1.42 * B], [2015, null]]) }),
      row({ edition: 2015, sheetRow: 3, ministry: '内閣府', number: '新27-5', name: '児童手当等交付金', initial: ini([[2015, 1.41 * B]]) }),
      row({ edition: 2015, sheetRow: 4, ministry: '農林水産省', number: '9', name: '調査', initial: ini([[2014, 5 * M], [2015, 6 * M]]) }),
      row({ edition: 2015, sheetRow: 5, ministry: '内閣府', number: '10', name: '施策推進経費', initial: ini([[2014, 7 * M], [2015, 8 * M]]) }),
      row({ edition: 2016, sheetRow: 2, ministry: '内閣府', number: '108', name: '児童手当等交付金', prevText: '新27-0005', initial: ini([[2013, 1.43 * B], [2014, 1.42 * B], [2015, 1.41 * B]]) }),
      row({ edition: 2016, sheetRow: 3, ministry: '国土交通省', number: '1', name: '別の事業', initial: ini([[2014, 5 * M], [2015, 6 * M]]) }), // 額が小さく名前も違う
      row({ edition: 2016, sheetRow: 4, ministry: '警察庁', number: '2', name: '施策推進経費', initial: ini([[2014, 7 * M], [2015, 8 * M]]) }), // 名前が合う
    ];
    const { links } = linkGkEditions(rows);
    expect(links.map(l => [l.sheetRow, l.prevSheetRow, l.strength, l.method])).toEqual([
      [2, 3, 'certain', '明示（名前か金額も合う）'],
      [2, 2, 'certain', '金額一致（府省をまたぐ。1,000 億円以上）'],
      [4, 5, 'certain', '金額一致+名前一致（府省をまたぐ）'],
    ]);
  });
  it('前年度の欄のくっついた番号（`2780280`）を分けて、前の版の 2 行につなぐ', () => {
    const rows = [
      row({ edition: 2014, sheetRow: 2, number: '278', name: '電源立地地域対策交付金', initial: ini([[2013, 7411 * M]]) }),
      row({ edition: 2014, sheetRow: 3, number: '280', name: '交付金事務等交付金', initial: ini([[2013, 2 * M]]) }),
      row({ edition: 2015, sheetRow: 2, number: '268', name: '電源立地地域対策交付金、交付金事務等交付金', prevText: '2780280', initial: ini([[2013, 7413 * M]]) }),
    ];
    const { links } = linkGkEditions(rows);
    expect(links.map(l => [l.sheetRow, l.prevSheetRow, l.strength, l.method])).toEqual([
      [2, 2, 'related', '明示のみ（名前も金額も違う。前身・関連の事業の可能性）［くっついた番号を分けて読んだ］'],
      [2, 3, 'related', '明示のみ（名前も金額も違う。前身・関連の事業の可能性）［くっついた番号を分けて読んだ］'],
    ]);
  });
});

describe('linkGkToRs', () => {
  it('府省＋2021〜2023 年度の当初予算＋事業名で、RS の予算事業 ID に結ぶ', () => {
    const rows = [
      row({ edition: 2023, sheetRow: 2, initial: ini([[2021, 3 * M], [2022, 4 * M], [2023, 5 * M]]) }),
      row({ edition: 2023, sheetRow: 3, name: '新しい名前', initial: ini([[2022, 6 * M], [2023, 7 * M]]) }),
      row({ edition: 2023, sheetRow: 4, name: '名前だけ' }),
      row({ edition: 2023, sheetRow: 5, ministry: '中小企業庁', name: '中小の事業', initial: ini([[2023, 8 * M]]) }),
    ];
    const out = linkGkToRs(rows, [rs('10', '研修事業', [[2021, 3 * M], [2022, 4 * M], [2023, 5 * M]]), rs('11', '古い名前', [[2022, 6 * M], [2023, 7 * M]]), rs('12', '名前だけ', []), { ...rs('13', '中小の事業', [[2023, 8 * M]]), ministry: '経済産業省' }]);
    expect(out.map(l => [l.sheetRow, l.rsId, l.method, l.strength])).toEqual([
      [2, '10', '金額一致+名前一致', 'certain'],
      [3, '11', '金額一致（名前違い）', 'certain'],
      [4, '12', '名前一致のみ（推測）', 'guess'],
      [5, '13', '金額一致+名前一致', 'certain'],
    ]);
  });
  it('2021〜2023 年度の当初予算が無い事業は、事業名が同じ 1 件と、補正予算などの額が、比べられるところですべて合えば確か。1 つでも違う・比べる額が無いときは推測のまま', () => {
    // 額の順: 補正予算・前年度から繰越し・予備費等・歳出予算現額・執行額
    const old = (sheetRow: number, name: string, hosei: number | null): GkLineageRow => row({ edition: 2023, sheetRow, name, others: new Map([[2021, [hosei, null, null, hosei, null]], [2023, [516_312 * M, null, null, 516_312 * M, null]]]) });
    const now = (id: string, name: string, hosei: number): GkRsInfo => ({ ...rs(id, name, []), others: new Map([[2021, [hosei, 0, 0, hosei, hosei].map(v => new Set([v]))], [2023, [516_311_515_000, 0, 0, 516_311_515_000, 516_311_515_000].map(v => new Set([v]))]]) });
    const rows = [
      old(2, '補助金', 31_681 * M),
      old(3, '額の違う補助金', 31_681 * M),
      row({ edition: 2023, sheetRow: 4, name: '額の無い補助金' }),
      { ...old(5, '当初予算の違う補助金', 31_681 * M), initial: ini([[2022, 9 * M]]) },
    ];
    const out = linkGkToRs(rows, [now('715', '補助金', 31_681 * M), now('2', '額の違う補助金', 40_000 * M), now('3', '額の無い補助金', 31_681 * M), now('4', '当初予算の違う補助金', 31_681 * M)]);
    expect(out.map(l => [l.rsId, l.method, l.strength])).toEqual([
      ['715', '補正・執行額などの一致+名前一致（当初予算なし）', 'certain'],
      ['2', '名前一致のみ（推測）', 'guess'],
      ['3', '名前一致のみ（推測）', 'guess'],
      ['4', '名前一致のみ（推測）', 'guess'],
    ]);
    // 確かなつなぎなので、系列が RS の事業まで延びる
    expect(gkLineage(rows, [now('715', '補助金', 31_681 * M)]).seriesOf.get('2023|2')).toBe('RS:715');
  });
});

describe('gkLineage', () => {
  it('確かなつなぎで、前後が 1 対 1 のときだけ系列を延ばし、2023 年度版から RS の ID に結ぶ。分割で切る', () => {
    const a = (y: number): Map<number, number | null> => ini([[y - 1, 3 * M], [y, 3 * M]]);
    const rows = [
      row({ edition: 2021, sheetRow: 2, number: '2021-府-20-1', initial: ini([[2020, 3 * M], [2021, 3 * M]]) }),
      row({ edition: 2022, sheetRow: 2, number: '2022-府-21-1', prevParts: '府|20|1|', initial: a(2022) }),
      row({ edition: 2023, sheetRow: 2, number: '2023-府-22-1', prevParts: '府|21|1|', initial: ini([[2021, 3 * M], [2022, 3 * M], [2023, 3 * M]]) }),
      // 2021 の 1 行が 2022 の 2 行に分かれる
      row({ edition: 2021, sheetRow: 3, number: '2021-府-20-2', name: '分かれる事業', initial: ini([[2021, 9 * M]]) }),
      row({ edition: 2022, sheetRow: 3, number: '2022-府-21-2', name: '分かれた一', prevParts: '府|20|2|', initial: ini([[2021, 9 * M]]) }),
      row({ edition: 2022, sheetRow: 4, number: '2022-府-21-3', name: '分かれた二', prevParts: '府|20|2|', initial: ini([[2021, 9 * M]]) }),
    ];
    const L = gkLineage(rows, [rs('500', '研修事業', [[2021, 3 * M], [2022, 3 * M], [2023, 3 * M]])]);
    expect(L.seriesOf.get('2021|2')).toBe('RS:500');
    expect(L.members.get('RS:500')).toEqual(['2021|2', '2022|2', '2023|2']);
    expect(L.seriesOf.get('2021|3')).toBe('GK:2021|3');
    expect(L.seriesOf.get('2022|3')).toBe('GK:2022|3');
    expect(L.stats.rsSeriesReach).toEqual({ 2021: 1 });
  });
});
