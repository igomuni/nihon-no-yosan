import { describe, expect, it } from 'vitest';
import { bidRate, bidders, convertGk, corpNumber, fractionToPercent1, gkLine, gkText, methodFlags, millionToYen, parseNendo, splitStartEnd, startEnd, unitToYen } from './gyoukaku-convert.ts';
import { readGkHeaders } from './gyoukaku-headers.ts';

describe('値の読み方', () => {
  it('棒だけのセルは空、名前は改行を除き、文は改行を LF にする', () => {
    expect(gkLine('-')).toBe('');
    expect(gkLine(' － ')).toBe('');
    expect(gkLine('―')).toBe('');
    expect(gkLine('随意契約\r\n（少額）')).toBe('随意契約(少額)');
    expect(gkText('一行目\r\n二行目')).toBe('一行目\n二行目');
  });
  it('百万円を円にする（浮動小数の誤差は円未満で丸める）', () => {
    expect(millionToYen('41.994999999999997')).toEqual({ ok: true, value: '41995000' });
    expect(millionToYen('1,234')).toEqual({ ok: true, value: '1234000000' });
    expect(millionToYen('▲ 10,952')).toEqual({ ok: true, value: '-10952000000' });
    expect(millionToYen('-0.5')).toEqual({ ok: true, value: '-500000' });
    expect(millionToYen('0')).toEqual({ ok: true, value: '0' });
    expect(millionToYen('-')).toEqual({ ok: true, value: '' });
    expect(millionToYen('0,7').ok).toBe(false);
    expect(millionToYen('227億円の内数').ok).toBe(false);
    expect(millionToYen('1,899\r\n(610,171)').ok).toBe(false);
  });
  it('執行率は割合を百分率・小数 1 桁に', () => {
    expect(fractionToPercent1('0.6875')).toEqual({ ok: true, value: '68.8' });
    expect(fractionToPercent1('1')).toEqual({ ok: true, value: '100.0' });
    expect(fractionToPercent1('95.1%')).toEqual({ ok: true, value: '95.1' });
    expect(fractionToPercent1('95.1%（注）').ok).toBe(false);
  });
  it('落札率は 1 以下とパーセント書式を割合とみなす', () => {
    expect(bidRate('89.5', false)).toEqual({ ok: true, value: '89.500' });
    expect(bidRate('0.7934', false)).toEqual({ ok: true, value: '79.340', fraction: true });
    expect(bidRate('1.02', true)).toEqual({ ok: true, value: '102.000', fraction: true });
    expect(bidRate('非公表', false).ok).toBe(false);
  });
  it('入札者数・法人番号', () => {
    expect(bidders('3')).toEqual({ ok: true, value: '3' });
    expect(bidders('企画競争').ok).toBe(false);
    expect(corpNumber('1010001000000')).toEqual({ ok: true, value: '1010001000000' });
    expect(corpNumber('１０１０００１０００００１')).toEqual({ ok: true, value: '1010001000001' });
    expect(corpNumber('1010001000000\n2010001000000').ok).toBe(false);
  });
  it('年度と、開始・終了の 4 列', () => {
    expect(parseNendo('平成２７年度')).toBe(2015);
    expect(parseNendo('令和元年度')).toBe(2019);
    expect(parseNendo('2020年度')).toBe(2020);
    expect(parseNendo('昭和50年度')).toBe(1975);
    expect(parseNendo('2048年度以降')).toBeNull();
    expect(startEnd('不明', '終了予定なし')).toEqual({ start: '', startUnknown: 'TRUE', end: '', noEnd: 'TRUE', ok: [true, true] });
    expect(parseNendo('２２年度')).toBe(2010);
    expect(splitStartEnd('平成24年度～平成27年度（予定）')).toEqual(['平成24年度', '平成27年度']);
    expect(splitStartEnd('平成23年度・終了（予定）なし')).toEqual(['平成23年度', '終了(予定)なし']);
    expect(splitStartEnd('開始年度　　：平成25年度\n終了(予定)年度：終了予定なし')).toEqual(['平成25年度', '終了予定なし']);
    expect(startEnd('平成24年度', '（未定）')).toEqual({ start: '2012', startUnknown: 'FALSE', end: '', noEnd: '', ok: [true, false] });
  });
  it('実施方法は RS の 6 列にある区分だけ印を付ける', () => {
    const m = methodFlags('直接実施、委託・請負,補助');
    expect(m.flags['実施方法ー直接実施']).toBe('1');
    expect(m.flags['実施方法ー補助']).toBe('1');
    expect(m.flags['実施方法ー交付']).toBe('');
    expect(m.other).toEqual(['委託・請負']);
  });
});

describe('convertGk', () => {
  // 2023 年度版の形の見出し（一部）
  const headers = [
    '府省庁', '事業名', '担当部局庁', '事業番号-1', '事業番号-2', '事業開始年度', '事業終了（予定）年度', '実施方法',
    '予算額・執行額（単位:百万円）-2022年度-予算の状況-当初予算', '予算額・執行額（単位:百万円）-2022年度-執行額', '予算額・執行額（単位:百万円）-2022年度-執行率（％）',
    '予算額・執行額（単位:百万円）-2023年度-予算の状況-当初予算', '予算額・執行額（単位:百万円）-2023年度-予算の状況-令和5年度第1次補正予算（内）',
    '予算額・執行額（単位:百万円）-2024年度要求-予算の状況-当初予算',
    '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-（項）', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-（目）', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目',
    '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-2023年度当初予算', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-令和6年度要求',
    '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-（項）-01', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-（目）-01', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-01',
    '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-2023年度当初予算-01', '2023・2024年度予算内訳（単位：百万円）-歳出予算項・目-令和6年度要求-01',
    '2023・2024年度予算内訳（単位：百万円）-計-2023年度当初予算', '2023・2024年度予算内訳（単位：百万円）-計-令和6年度要求',
    '支出先上位10者リスト-A.支払先-1-支出先', '支出先上位10者リスト-A.支払先-1-法人番号', '支出先上位10者リスト-A.支払先-1-支出額（百万円）', '支出先上位10者リスト-A.支払先-1-落札率',
    '支出先上位10者リスト-a.支払先-1-支出先', '支出先上位10者リスト-a.支払先-1-支出額（百万円）',
    '費目・使途（「資金の流れ」においてブロックごとに最大の金額が支出されている者について記載する。）-A.支払先-費目',
    '費目・使途（「資金の流れ」においてブロックごとに最大の金額が支出されている者について記載する。）-A.支払先-金額（百万円）',
    '費目・使途（「資金の流れ」においてブロックごとに最大の金額が支出されている者について記載する。）-A.支払先-計',
  ];
  const info = readGkHeaders(headers);
  const cells = [
    '内閣府', '事業X', '大臣官房', '2023', '府', '平成13年度', '終了予定なし', '直接実施、委託・請負',
    '100', '80', '0.8', '120', '5', '130',
    '(項)', '', '経済協力費', '-', '-',
    '', '(目)', '庁費', '120', '130',
    '120', '130',
    '株式会社甲', '1010001000000', '50.5', '0.95',
    '株式会社乙', '-',
    '庁費', '50.5', '50.5',
  ];
  const out = convertGk(info, [{ row: 2, cells }, { row: 3, cells: headers.map(() => '') }]);

  it('版の年度と 1-2', () => {
    expect(out.year).toBe(2023);
    expect(out.tables['1-2']).toHaveLength(1);
    const r = out.tables['1-2'][0];
    expect(r?.['事業年度']).toBe('2023');
    expect(r?.['旧事業番号']).toBe('2023-府');
    expect(r?.['事業開始年度']).toBe('2001');
    expect(r?.['終了予定なし']).toBe('TRUE');
    expect(r?.['実施方法ー直接実施']).toBe('1');
    expect(r?.['旧DB:実施方法']).toBe('直接実施、委託・請負');
    expect(out.stats.skippedRows).toBe(1);
  });
  it('2-1 は年度ごと。要求は版の年度の行', () => {
    const rows = out.tables['2-1'];
    expect(rows.map(r => r['予算年度'])).toEqual(['2022', '2023']);
    expect(rows[0]?.['執行額(一般会計・特別会計合計)']).toBe('80000000');
    expect(rows[0]?.['執行率']).toBe('80.0');
    expect(rows[1]?.['当初予算(一般会計・特別会計合計)']).toBe('120000000');
    expect(rows[1]?.['翌年度要求額(一般会計・特別会計合計)']).toBe('130000000');
    expect(rows[1]?.['旧DB:第1次補正予算(内)']).toBe('5000000');
  });
  it('2-2 は項の下の目。額の無い項の行は出さない', () => {
    expect(out.tables['2-2'].map(r => [r['項'], r['目'], r['予算額(歳出予算項目ごと)'], r['翌年度要求額(歳出予算項目ごと)']])).toEqual([['経済協力費', '庁費', '120000000', '130000000']]);
    expect(out.stats.breakdownTotalMismatch).toEqual({ initial: 0, request: 0 });
  });
  it('5-1 は大文字と小文字のブロックを別に、落札率は百分率に', () => {
    const rows = out.tables['5-1'];
    expect(rows.map(r => [r['支出先ブロック番号'], r['支出先名'], r['金額'], r['落札率(%)']])).toEqual([
      ['A', '株式会社甲', '50500000', '95.000'],
      ['a', '株式会社乙', '', ''],
    ]);
    expect(out.stats.bidRateFractions).toBe(1);
  });
  it('5-3 と合計', () => {
    expect(out.tables['5-3'].map(r => [r['支出先ブロック番号'], r['費目'], r['金額']])).toEqual([['A', '庁費', '50500000']]);
    expect(out.stats.himokuTotalMismatch).toBe(0);
    expect(out.stats.sums['5-1:金額']).toBe('50500000');
  });
  it('補正一覧の行は、2-1 の金額を書かれていた単位で読み、旧DB:補正に印を付ける（年度・列を書いたものはそのセルだけ）', () => {
    const fix = { edition: 2023, sheetRow: 2, ministry: '内閣府', name: '事業X', reason: '理由' };
    const o2 = convertGk(info, [{ row: 2, cells }], [{ ...fix, unit: '千円' }]);
    expect(o2.tables['2-1'].map(r => [r['当初予算(一般会計・特別会計合計)'], r['執行額(一般会計・特別会計合計)'], r['翌年度要求額(一般会計・特別会計合計)'] ?? ''])).toEqual([['100000', '80000', ''], ['120000', '', '130000']]);
    expect(o2.tables['2-1'][0]?.['旧DB:補正']).toContain('千円として読んだ');
    expect(o2.tables['2-2'][0]?.['予算額(歳出予算項目ごと)']).toBe('120000000');
    expect(o2.stats.corrected).toBe(1);
    const o3 = convertGk(info, [{ row: 2, cells }], [{ ...fix, unit: '円', year: 2023, column: '当初予算(一般会計・特別会計合計)' }]);
    expect(o3.tables['2-1'].map(r => [r['当初予算(一般会計・特別会計合計)'], Boolean(r['旧DB:補正'])])).toEqual([['100000000', false], ['120', true]]);
    expect(() => convertGk(info, [{ row: 2, cells }], [{ ...fix, name: '別の事業', unit: '円' }])).toThrow('補正一覧の行が事業シートと違う');
    expect(() => convertGk(info, [{ row: 2, cells }], [{ ...fix, sheetRow: 9, unit: '円' }])).toThrow('直す値が事業シートに無い');
  });
  it('unitToYen', () => {
    expect(unitToYen('7299221000', '円')).toEqual({ ok: true, value: '7299221000' });
    expect(unitToYen('544238', '千円')).toEqual({ ok: true, value: '544238000' });
    expect(unitToYen('214.086088', '兆円')).toEqual({ ok: true, value: '214086088000000' });
    expect(unitToYen('', '円')).toEqual({ ok: true, value: '' });
  });
  it('名前の無い支出先は残し、金額があれば記録する', () => {
    const c2 = [...cells];
    c2[headers.indexOf('支出先上位10者リスト-A.支払先-1-支出先')] = '';
    const o2 = convertGk(info, [{ row: 2, cells: c2 }]);
    expect(o2.tables['5-1'].map(r => [r['支出先名'], r['金額']])).toContainEqual(['', '50500000']);
    expect(o2.anomalies.filter(a => a.reason === '支出先名が無いのに金額がある')).toHaveLength(1);
    expect(o2.stats.sums['5-1:金額（支出先名なし）']).toBe('50500000');
  });
});
