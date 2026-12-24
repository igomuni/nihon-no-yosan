import { describe, expect, it } from 'vitest';
import { isLocalGovCode, mergeLocalGovs, readSupportList, splitLocalGovName, STANDARD_SYSTEMS } from './local-gov-standardization.ts';

const head = ['団体コード', '団体名', '自治体区分', ...STANDARD_SYSTEMS.map((s, i) => `${String(i + 1).padStart(2, '0')}．${s}`)];
const row = (code: string, name: string, kind: string, ...nos: number[]): string[] => [code, name, kind, ...STANDARD_SYSTEMS.map((_, i) => (nos.includes(i + 1) ? '●' : ''))];

describe('readSupportList', () => {
  it('題名を飛ばし、印の列を業務番号にする', () => {
    expect(readSupportList([['【一覧】'], [], head, row('011002', '北海道札幌市', '指定都市', 1, 21), []])).toEqual([
      { code: '011002', prefecture: '北海道', name: '札幌市', kind: '指定都市', systems: ['01', '21'] },
    ]);
  });
  it('前の版の見出し（全角の数字と改行）も読む', () => {
    const old = head.map((h, i) => (i < 3 ? h : `${i - 2}．\n${STANDARD_SYSTEMS[i - 3]}`.replace(/^\d(?=．)/u, d => String.fromCharCode(d.charCodeAt(0) + 0xfee0))));
    expect(old[3]).toBe('１．\n住民基本台帳');
    expect(readSupportList([old, row('462012', '鹿児島県鹿児島市', '中核市', 14)])[0]?.systems).toEqual(['14']);
  });
  it('決まった形と違えば止まる', () => {
    const ok = row('011002', '北海道札幌市', '指定都市', 1);
    expect(() => readSupportList([head, ok, ok])).toThrow('重なる');
    expect(() => readSupportList([head, row('011003', '北海道札幌市', '指定都市', 1)])).toThrow('団体コード');
    expect(() => readSupportList([head, ok.map(c => (c === '●' ? '○' : c))])).toThrow('印が違う');
    expect(() => readSupportList([head, row('011002', '北海道札幌市', '指定都市')])).toThrow('1 つもない');
    expect(() => readSupportList([head.with(3, '01．戸籍'), ok])).toThrow('見出し');
    expect(() => readSupportList([ok])).toThrow('見出し');
  });
});

describe('団体', () => {
  it('検査数字を確かめる', () => {
    expect(['011002', '462012', '131016'].map(isLocalGovCode)).toEqual([true, true, true]);
    expect(isLocalGovCode('011003')).toBe(false);
  });
  it('都道府県と名前に分ける', () => {
    expect(splitLocalGovName('神奈川県横浜市')).toEqual({ prefecture: '神奈川県', name: '横浜市' });
    expect(splitLocalGovName('京都府京都市')).toEqual({ prefecture: '京都府', name: '京都市' });
    expect(splitLocalGovName('岩手県')).toEqual({ prefecture: '岩手県', name: '岩手県' });
  });
  it('版をまたいで 1 つにまとめ、名前が違えば止まる', () => {
    const a = { code: '462012', prefecture: '鹿児島県', name: '鹿児島市', kind: '中核市' };
    const b = { code: '011002', prefecture: '北海道', name: '札幌市', kind: '指定都市' };
    expect(mergeLocalGovs([[a], [b, a]])).toEqual([b, a]);
    expect(() => mergeLocalGovs([[a], [{ ...a, kind: '一般市' }]])).toThrow('462012');
  });
});
