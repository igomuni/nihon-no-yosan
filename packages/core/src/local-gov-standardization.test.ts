import { describe, expect, it } from 'vitest';
import { buildLocalGovs, isLocalGovCode, readCodeTable, readSupportList, splitLocalGovName, STANDARD_SYSTEMS } from './local-gov-standardization.ts';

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
  const table = readCodeTable(
    [['団体コード', '都道府県名\n（漢字）', '市区町村名\n（漢字）'], ['010006', '北海道', ''], ['011002', '北海道', '札幌市'], ['012041', '北海道', '旭川市'], ['012033', '北海道', '小樽市'], ['016951', '北海道', '色丹村'], ['131016', '東京都', '千代田区']],
    ['016951'],
  );
  const sapporo = { code: '011002', prefecture: '北海道', name: '札幌市', kind: '指定都市' };
  it('団体コード表に、一覧の区分と中核市を合わせる', () => {
    expect(buildLocalGovs(table, [[sapporo], [sapporo]], ['012041']).map(g => [g.code, g.name, g.kind])).toEqual([
      ['010006', '北海道', '都道府県'],
      ['011002', '札幌市', '指定都市'],
      ['012033', '小樽市', '一般市'],
      ['012041', '旭川市', '中核市'],
      ['131016', '千代田区', '特別区'],
    ]);
  });
  it('食い違えば止まる', () => {
    expect(() => buildLocalGovs(table, [[{ ...sapporo, name: '函館市' }]], [])).toThrow('名前が違う');
    expect(() => buildLocalGovs(table, [[sapporo], [{ ...sapporo, kind: '中核市' }]], [])).toThrow('版で区分');
    expect(() => buildLocalGovs(table, [], ['062014'])).toThrow('062014');
    expect(() => readCodeTable([['団体コード'], ['010006', '北海道', '']], ['016951'])).toThrow('除く団体');
  });
});
