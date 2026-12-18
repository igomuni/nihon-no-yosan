import { describe, expect, it } from 'vitest';
import type { LifecycleKou } from '@nihon-no-yosan/core';
import { buildGkMokuLink, gkMokuText } from './rs-old-link.ts';

const kou = (o: Partial<LifecycleKou>): LifecycleKou => ({ id: '', year: 2018, account: 'general', ministry: '', org: '', specialAccount: '', subAccount: '', code: '', name: '', seenIn: ['budget'], ...o });
const book = {
  kous: [
    kou({ id: 'S', ministry: '文部科学省', org: 'スポーツ庁', name: 'スポーツ振興費' }),
    kou({ id: 'A1', ministry: '文部科学省', org: '文部科学本省', name: '初等中等教育振興費' }),
    kou({ id: 'A2', ministry: '文部科学省', org: '文部科学本省', name: '高等教育振興費' }),
    kou({ id: 'A3', ministry: '文部科学省', org: '文化庁', name: '文化振興費' }),
    kou({ id: 'P', ministry: '内閣府', org: '警察庁', name: '警察庁共通費' }),
    kou({ id: 'K', ministry: '国土交通省', org: '国土交通本省', name: '河川整備事業費' }),
    kou({ id: 'E1', account: 'special', ministry: '厚生労働省', specialAccount: '労働保険', subAccount: '雇用勘定', name: '雇用安定事業費' }),
    kou({ id: 'E2', account: 'special', ministry: '厚生労働省', specialAccount: '労働保険', subAccount: '労災勘定', name: '社会復帰促進等事業費' }),
    kou({ id: 'G', ministry: '厚生労働省', org: '厚生労働本省', name: '労働政策推進費' }),
    kou({ id: 'R', ministry: '文部科学省', org: '文部科学本省', name: '要求だけ', requestOnly: 'reqOnly' }),
  ],
  moku: [
    ['S', 'スポーツ振興事業委託費', 1000], ['A1', '職員旅費', 500], ['A2', '職員旅費', 5], ['A3', '職員旅費', 50], ['A1', '諸謝金', 10], ['A2', '諸謝金', 10], ['A3', '諸謝金', 10],
    ['P', '庁費', 100], ['E1', '庁費', 100], ['E2', '庁費', 100], ['G', '庁費', 100], ['R', 'スポーツ振興事業委託費', 1],
  ] as const,
};
const ov = (sr: string, o: Record<string, string> = {}): Record<string, string> => ({ '旧DB:シート行': sr, 府省庁: '文部科学省', '局・庁': '初等中等教育局', '旧DB:会計区分': '一般会計', ...o });
const b = (sr: string, moku: string, yen: number | string): Record<string, string> => ({ '旧DB:シート行': sr, 予算年度: '2018', 予算種別: '当初予算', 目: moku, '予算額(歳出予算項目ごと)': String(yen) });

describe('gkMokuText', () => {
  it('drops (目), 外N目, a trailing (…勘定) and a wrapping (…), and reads (項) and (事項)', () => {
    expect(gkMokuText('(目)職員旅費')).toEqual({ key: '職員旅費', tag: '', accounts: [] });
    expect(gkMokuText('医療保険給付費国庫負担金外2目')).toEqual({ key: '医療保険給付費国庫負担金', tag: '', accounts: [] });
    expect(gkMokuText('庁費(一般会計・雇用勘定)')).toEqual({ key: '庁費', tag: '', accounts: ['一般会計', '雇用勘定'] });
    expect(gkMokuText('（保健衛生医療調査等推進事業費補助金）').key).toBe('保健衛生医療調査等推進事業費補助金');
    expect(gkMokuText('(項)住宅市場整備推進費')).toEqual({ key: '住宅市場整備推進費', tag: '項', accounts: [] });
    expect(gkMokuText('(事項)住宅市場の環境整備の推進に必要な経費').tag).toBe('事項');
  });
});

describe('buildGkMokuLink', () => {
  const overview = [
    ov('1'), ov('2', { '局・庁': '文化庁' }),
    ov('3', { 府省庁: '警察庁', '局・庁': '' }),
    ov('4', { 府省庁: '国土交通省' }),
    ov('5', { 府省庁: '厚生労働省', '旧DB:会計区分': '一般会計、労働保険特別会計雇用勘定' }),
    ov('6', { '旧DB:会計区分': '' }),
    ov('7', { 府省庁: '厚生労働省', '旧DB:会計区分': '労働保険特別会計労災勘定、労働保険特別会計雇用勘定' }),
    ov('8', { '局・庁': '高等教育局' }),
  ];
  const rows = buildGkMokuLink(2018, [
    b('1', 'スポーツ振興事業委託費', 3_000_000), //  0 目名の目を持つ項が 1 つ（要求だけの項は数えない）
    b('1', '職員旅費', 100_000), //  1 RS の項名が先
    b('1', '諸謝金', 1_000), //  2 候補 3 つ、どれも額が足り、RS の項名で絞る
    b('2', '諸謝金', 1_000), //  3 局・庁（文化庁）が組織と同じ項が 1 つ
    b('1', '職員旅費', 1_000), //  4 候補 3 つ、どれも額が足り、RS の項名で絞る
    b('3', '庁費', ''), //  5 警察庁 → 内閣府の組織の警察庁
    b('4', '河川整備事業費', 9), //  6 目の欄に項名
    b('4', '(項)河川整備事業費', 9), //  7
    b('1', 'その他', 9), //  8
    b('1', '人件費', 9), //  9 目名が予算書に無い
    b('5', '庁費', 9), // 10 一般会計（厚生労働省）と雇用勘定の 2 つ
    b('5', '庁費(雇用勘定)', 9), // 11 括弧の勘定で絞る
    b('6', '職員旅費', 9), // 12 会計区分が空
    b('7', '庁費', 9), // 13 労災・雇用の 2 つの勘定
    b('1', '(事項)初等中等教育の推進に必要な経費', 9), // 14
    b('8', '職員旅費', 100_000), // 15 RS も局・庁も無い。候補 3 つのうち、目の額（千円）× 1000 が行の額以上なのは A1 だけ（500 千円。A2 は 5 千円、A3 は 50 千円）
  ], overview, book, sr => (sr === '1' ? new Set(['初等中等教育振興費']) : new Set()));
  it('links a row whose 目名 is held by one 項 of the 府省庁 and 会計', () => {
    expect([rows[0]!.status, rows[0]!.kouId]).toEqual(['moku', 'S']);
    expect([rows[5]!.status, rows[5]!.kouId, rows[5]!.yen]).toEqual(['moku', 'P', null]);
  });
  it('narrows several candidates by the RS 項名, the 局・庁 and the 予算書 amount, in that order, and links only when one remains', () => {
    expect([rows[15]!.status, rows[15]!.kouId]).toEqual(['mokuAmount', 'A1']);
    expect([rows[1]!.status, rows[1]!.kouId]).toEqual(['mokuRsKou', 'A1']);
    expect([rows[3]!.status, rows[3]!.kouId]).toEqual(['mokuBureau', 'A3']);
    expect([rows[4]!.status, rows[4]!.kouId]).toEqual(['mokuRsKou', 'A1']);
    expect([rows[2]!.status, rows[2]!.kouId, rows[2]!.candidates]).toEqual(['mokuRsKou', 'A1', ['A1', 'A2', 'A3']]);
  });
  it('keeps the rows it cannot decide, with their candidates', () => {
    expect([rows[10]!.status, rows[10]!.candidates]).toEqual(['ambiguous', ['G', 'E1']]);
    expect([rows[13]!.status, rows[13]!.candidates]).toEqual(['ambiguous', ['E1', 'E2']]);
  });
  it('uses the 勘定 written after the 目名', () => {
    expect([rows[11]!.status, rows[11]!.kouId]).toEqual(['moku', 'E1']);
  });
  it('links a 項名 written in the 目 column to that 項, and does not link その他, unknown 目名, 事項 and an unknown 会計区分', () => {
    expect([rows[6]!.status, rows[6]!.kouId]).toEqual(['kouName', 'K']);
    expect([rows[7]!.status, rows[7]!.kouId]).toEqual(['kouName', 'K']);
    expect(rows.slice(8, 10).map(r => r.status)).toEqual(['sonota', 'noMoku']);
    expect([rows[12]!.status, rows[14]!.status]).toEqual(['noAccount', 'notMoku']);
  });
  it('links by the 項 column when the edition has it (2023 年度版), and falls back to the 目名 when the 項 is not found', () => {
    const r = buildGkMokuLink(2018, [{ ...b('1', '職員旅費', 9), 項: '高等教育振興費' }, { ...b('1', 'スポーツ振興事業委託費', 9), 項: '無い項' }], overview, book, () => new Set());
    expect(r.map(x => [x.status, x.kouId])).toEqual([['kou', 'A2'], ['moku', 'S']]);
  });
  it('marks every row of a year without the 予算書 as noBook', () => {
    expect(buildGkMokuLink(2016, [{ ...b('1', '職員旅費', 9), 予算年度: '2016' }], overview, book, () => new Set()).map(r => r.status)).toEqual(['noBook']);
  });
});
