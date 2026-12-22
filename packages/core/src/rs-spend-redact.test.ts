import { describe, expect, it } from 'vitest';
import { normalizeRsText } from './csv.ts';
import { assertSpendColumns, hasNoCorpNumber, placeMasker, redactSpend, REDACT_MARK, type SpendKey } from './rs-spend-redact.ts';
import type { Rec } from './csv.ts';
import type { PayeeNameLists } from './payee-name.ts';

// 人の名前は、すべて架空のもの
const lists: PayeeNameLists = { municipalities: new Set(['高山市', '岐阜県高山市']), reviewed: new Set(), maskedPlaces: [] };

const empty = (): Record<SpendKey, Rec[]> => ({ '5-1': [], '5-2': [], '5-3': [], '5-4': [] });
const r51 = (name: string, corp: string, extra: Rec = {}): Rec => ({ 府省庁: '厚生労働省', 支出先名: name, 法人番号: corp, 所在地: '東京都千代田区', 契約概要: '', ...extra });

describe('hasNoCorpNumber', () => {
  it('空と 9 だけは「ない」', () => {
    expect(hasNoCorpNumber('')).toBe(true);
    expect(hasNoCorpNumber(undefined)).toBe(true);
    expect(hasNoCorpNumber('9999999999999')).toBe(true);
    expect(hasNoCorpNumber('1234567890123')).toBe(false);
  });
});

describe('redactSpend', () => {
  const input = empty();
  input['5-1'] = [
    r51('山田太郎', ''),
    r51('山田太郎', '9999999999999'),
    r51('株式会社甲', '1111111111111'),
    r51('株式会社甲', ''), // 法人番号のある行にも出る名前は残す
    r51('受給者(一括)', ''), // 集計
    r51('九州防衛局', ''), // 機関
    r51('東京都', ''), // 自治体
    r51('厚生労働省', ''), // 府省庁
    r51('World Bank', ''), // 外国の組織を示す英語の語
    r51('Incorporated大郎', ''), // 英語の語は単独でないと当たらない → 伏せる
    r51('鈴木花子', '', { 契約概要: '鈴木花子への委託' }),
    r51('法人あり', '2222222222222', { 契約概要: '山田太郎のほか' }),
  ];
  input['5-2'] = [{ 府省庁: '厚生労働省', 支出元の支出先ブロック名: '山田太郎', 支出先の支出先ブロック名: 'A', 資金の流れの補足情報: '', 国自らが支出する間接経費の項目: '' }];
  const out = redactSpend(input, { lists });
  const names = out.tables['5-1'].map(r => r['支出先名']);

  it('個人名らしい名前を置き換え、集計・機関・法人番号のある名前は残す', () => {
    expect(names).toEqual([REDACT_MARK, REDACT_MARK, '株式会社甲', '株式会社甲', '受給者(一括)', '九州防衛局', '東京都', '厚生労働省', 'World Bank', REDACT_MARK, REDACT_MARK, '法人あり']);
  });
  it('法人番号がない行の所在地は置き換え、ある行は残す', () => {
    const a = out.tables['5-1'].map(r => r['所在地']);
    expect(a[0]).toBe(REDACT_MARK);
    expect(a[2]).toBe('東京都千代田区');
    expect(a[3]).toBe(REDACT_MARK);
  });
  it('自由記述にも置き換えた名前が出れば置き換える（法人番号のある行も）', () => {
    expect(out.tables['5-1'][10]!['契約概要']).toBe(`${REDACT_MARK}への委託`);
    expect(out.tables['5-1'][11]!['契約概要']).toBe(`${REDACT_MARK}のほか`);
    expect(out.tables['5-2'][0]!['支出元の支出先ブロック名']).toBe(REDACT_MARK);
  });
  it('元の行は変えない', () => {
    expect(input['5-1'][0]!['支出先名']).toBe('山田太郎');
  });
  it('伏せたあとの表をもう一度通しても、変わらない', () => {
    const t = empty();
    t['5-1'] = [r51('山田太郎', ''), r51('見本協会 会長 鈴木花子', ''), r51('会社A', ''), r51('株式会社乙', '3333333333333', { 契約概要: '山田太郎への委託' })];
    const once = redactSpend(t, { lists }).tables;
    expect(redactSpend(once, { lists }).tables).toEqual(once);
  });
  it('件数を数える', () => {
    expect(out.report.maskedDistinctNames).toBe(3);
    expect(out.report.stat['5-1']!.nameMaskedRows).toBe(4);
  });
  it('自治体と、公開元が匿名にした名前は残す', () => {
    const t = empty();
    t['5-1'] = ['高山市', '岐阜県高山市', '個人A', '委員B'].map(n => r51(n, ''));
    expect(redactSpend(t, { lists }).tables['5-1'].map(r => r['支出先名'])).toEqual(['高山市', '岐阜県高山市', '個人A', '委員B']);
  });
  it('組織名のうしろの姓名は、その部分だけ伏せる（法人番号のある行も）。自由記述では、空白の有無が違っても伏せる', () => {
    const t = empty();
    t['5-1'] = [r51('見本協会 会長 山田 太郎', ''), r51('学校法人見本学園 理事長 鈴木花子', '4444444444444', { 契約概要: '山田太郎による講演' })];
    const o = redactSpend(t, { lists });
    expect(o.tables['5-1'].map(r => r['支出先名'])).toEqual([`見本協会 会長 ${REDACT_MARK}`, `学校法人見本学園 理事長 ${REDACT_MARK}`]);
    expect(o.tables['5-1'][1]!['契約概要']).toBe(`${REDACT_MARK}による講演`);
    expect(o.report.stat['5-1']).toMatchObject({ nameMaskedRows: 0, namePartMaskedRows: 2, freeReplacements: 1 });
  });
  it('自由記述の語を、途中で切らない（団体・匿名の名前や、短い語、英字の語の一部では置き換えない）', () => {
    const t = empty();
    t['5-1'] = [r51('会社A', ''), r51('見本刑務所', ''), r51('泉', ''), r51('Taro Mi', ''), r51('株式会社丙', '5555555555555', { 契約概要: '株式会社AIST Solutions、見本刑務所職員宿舎改修、泉水調査、Taro Mihon館' })];
    expect(redactSpend(t, { lists }).tables['5-1'][4]!['契約概要']).toBe('株式会社AIST Solutions、見本刑務所職員宿舎改修、泉水調査、Taro Mihon館');
  });
  it('自由記述に 20 回以上出る語は、一般の語として自由記述では置き換えない', () => {
    const many = empty();
    many['5-1'] = [r51('見本太郎', ''), ...Array.from({ length: 20 }, () => r51('株式会社乙', '3333333333333', { 契約概要: '見本太郎の件' }))];
    const o = redactSpend(many, { lists });
    expect(o.tables['5-1'][0]!['支出先名']).toBe(REDACT_MARK);
    expect(o.tables['5-1'][1]!['契約概要']).toBe('見本太郎の件');
    expect(o.report.freeTextNamesExcludedAsGeneric).toBe(1);
  });
});

describe('場所の一覧（maskedPlaces）', () => {
  const M = REDACT_MARK;
  const places: PayeeNameLists = {
    ...lists,
    maskedPlaces: [
      { column: '支出先名', corp: '6666666666666', masked: M },
      { column: '支出先名', corp: '', masked: `株式会社見本組${M}` },
      { column: '自由記述', corp: '7777777777777', masked: M },
      { column: '自由記述', corp: '', masked: `見本装置の研究開発(${M})` },
      { column: '自由記述', corp: '', masked: `航空券(${M} 見本博物館)、${M}氏` },
      { column: '所在地', corp: '', masked: `東京都見本区1番地${M}方` },
    ],
  };
  const t = empty();
  t['5-1'] = [
    r51('山田太郎', '6666666666666', { 契約概要: '見本装置の研究開発(鈴木 花子)', 所在地: '東京都見本区1番地山田太郎方' }),
    r51('見本次郎', '7777777777777', { 契約概要: '見本装置の研究開発(第2期)' }), // 番号の違う行と、名前の形でない注記には当てない
    r51('株式会社見本組山田 太郎', '7777777777777', { 契約概要: '航空券(Hanako Suzuki 見本博物館)、山田氏' }),
    r51('株式会社見本組東京支店', '7777777777777', { 契約概要: '人件費等', 事業を行う上での役割: '鈴木 花子' }),
  ];
  const o = redactSpend(t, { lists: places });
  it('一覧に当たるセルだけを、伏せたあとの文にする', () => {
    expect(o.tables['5-1'].map(r => r['支出先名'])).toEqual([M, '見本次郎', `株式会社見本組${M}`, '株式会社見本組東京支店']);
    expect(o.tables['5-1'].map(r => r['契約概要'])).toEqual([`見本装置の研究開発(${M})`, '見本装置の研究開発(第2期)', `航空券(${M} 見本博物館)、${M}氏`, '人件費等']);
    expect(o.tables['5-1'][3]!['事業を行う上での役割']).toBe(M);
    expect(o.tables['5-1'][0]!['所在地']).toBe(`東京都見本区1番地${M}方`);
    expect(o.report.stat['5-1']!.placeCells).toBe(6);
  });
  it('もう一度通しても、変わらない', () => {
    expect(redactSpend(o.tables, { lists: places }).tables).toEqual(o.tables);
  });
  it('伏せる所の無い文と、短くて法人番号の無い文は、止まる', () => {
    expect(() => placeMasker([{ column: '自由記述', corp: '', masked: '見本の文だけ' }])).toThrow('伏せる所');
    expect(() => placeMasker([{ column: '支出先名', corp: '', masked: M }])).toThrow('法人番号');
  });
});

describe('redactSpend on full-width (September) input', () => {
  it('keeps foreign organizations written in full-width letters once the text is normalized', () => {
    const raw = empty();
    raw['5-1'] = [r51('ＡＡＩＣ\u3000Ｐａｒｔｎｅｒｓ\u3000Ａｆｒｉｃａ\u3000Ｌｉｍｉｔｅｄ', ''), r51('山田太郎', '')];
    const norm = empty();
    norm['5-1'] = raw['5-1'].map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, normalizeRsText(v)])));
    expect(redactSpend(norm, { lists }).tables['5-1'].map(r => r['支出先名'])).toEqual(['AAIC Partners Africa Limited', REDACT_MARK]);
    // 正規化しないと、全角の英字は規則（英語の組織語）に当たらず、伏せすぎになる
    expect(redactSpend(raw, { lists }).tables['5-1'][0]!['支出先名']).toBe(REDACT_MARK);
  });
});

describe('assertSpendColumns', () => {
  const h51 = ['支出先名', '法人番号', '所在地', '支出先ブロック名', '事業を行う上での役割', '契約概要', '具体的な契約方式等', 'その他の契約', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(支出額10億円以上)', 'その他支出先'];
  it('passes when every column to redact exists, and stops when one is renamed', () => {
    expect(() => assertSpendColumns('5-1', h51)).not.toThrow();
    expect(() => assertSpendColumns('5-1', h51.map(c => (c === '契約概要' ? '契約概要等' : c)))).toThrow('契約概要');
  });
  it('accepts either edition of 5-4 (the 理由 column differs; その他の契約 exists only in the older one)', () => {
    const base = ['契約先名(国庫債務負担行為等による契約)', '契約先の法人番号(国庫債務負担行為等による契約)', '契約先の所在地(国庫債務負担行為等による契約)', '契約概要(契約名)(国庫債務負担行為等による契約)', 'その他の契約(国庫債務負担行為等による契約)', '具体的な契約方式等(国庫債務負担行為等による契約)'];
    expect(() => assertSpendColumns('5-4', [...base, 'その他の契約', '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)(国庫債務負担行為等による契約)'])).not.toThrow();
    expect(() => assertSpendColumns('5-4', [...base, '一者応札・一者応募又は競争性のない随意契約となった理由及び改善策(契約額10億円以上)/落札率が非公開の理由(国庫債務負担行為等による契約)'])).not.toThrow();
    expect(() => assertSpendColumns('5-4', base.slice(1))).toThrow('契約先名');
  });
});
