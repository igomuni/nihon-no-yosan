import { describe, expect, it } from 'vitest';
import { eraYear, prepHeader, readGkHeaders } from './gyoukaku-headers.ts';

describe('prepHeader・eraYear', () => {
  it('表示ゆれだけを直す', () => {
    expect(prepHeader('支出額\r\n（百万円）')).toBe('支出額(百万円)');
    expect(prepHeader('グル－プ')).toBe('グループ');
    expect(prepHeader('①')).toBe('〔1〕');
  });
  it('元号の無い 2 桁は 11 以上を平成、10 以下を令和', () => {
    expect(eraYear(undefined, '27')).toBe(2015);
    expect(eraYear(undefined, '3')).toBe(2021);
    expect(eraYear('令和', '元')).toBe(2019);
    expect(eraYear(undefined, '2023')).toBe(2023);
  });
});

describe('readGkHeaders', () => {
  it('2014 年度版の支出先は、グループの列から次のグループの手前までを 1 行と数える', () => {
    const info = readGkHeaders([
      '府省', '事業名', '予算額・執行額（単位:百万円）-予算の状況-当初予算-26年度', '予算額・執行額（単位:百万円）-27年度要求-当初予算',
      '支出先上位10者リスト-グループ-1', '支出先上位10者リスト-グループ-番号-1', '支出先上位10者リスト-グループ-支出先-1',
      '支出先上位10者リスト-グループ-1', '支出先上位10者リスト-グループ-番号', '支出先上位10者リスト-グループ-支出先-2',
    ]);
    expect(info.base).toBe(2014);
    const spend = info.columns.filter(c => c.field.startsWith('支出先-')).map(c => [c.field, c.row]);
    expect(spend).toEqual([['支出先-グループ', 1], ['支出先-番号', 1], ['支出先-支出先', 1], ['支出先-グループ', 2], ['支出先-番号', 2], ['支出先-支出先', 2]]);
    expect(info.columns.find(c => c.field === '当初予算')?.year).toBe(2014);
    expect(info.columns.find(c => c.field === '要求-当初予算')?.year).toBe(2015);
  });
  it('2021 年度版からの「-01」は取り除いて数え直す。読めない見出しは止まる', () => {
    const info = readGkHeaders([
      '事業名', '予算額・執行額（単位:百万円）-2022年度要求-予算の状況-当初予算',
      '2021・2022年度予算内訳（単位：百万円）-歳出予算目', '2021・2022年度予算内訳（単位：百万円）-歳出予算目-01',
    ]);
    expect(info.base).toBe(2021);
    expect(info.columns.filter(c => c.field === '内訳-目').map(c => c.row)).toEqual([1, 2]);
    expect(() => readGkHeaders(['予算額・執行額（単位:百万円）-2022年度要求-予算の状況-当初予算', '支出先上位10者リスト-A.支払先-1-謎'])).toThrow();
  });
});
