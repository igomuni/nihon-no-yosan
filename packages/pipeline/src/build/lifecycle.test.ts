import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildLifecycle, requestOnlyFromRequestKou, sameYearPairsOf, type LifecycleRequestOnlyRow, type LifecycleSource } from './lifecycle.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

// 入力の置き場は年度と同じ名前のディレクトリ（本番の設定は `LIFECYCLE_SOURCES`）
const YEARS = [2023, 2024];
const SOURCES: LifecycleSource[] = YEARS.map(year => ({ year, budget: String(year), supp: { general: String(year), special: String(year) }, settle: { general: String(year), special: String(year) } }));
const AMT = '令和5年度要求額(千円)の合計';
const SETTLE_HEAD = '歳出予算額(円)の合計,前年度繰越額(円)の合計,予備費使用額(円)の合計,流用等増△減額(円)の合計,予算決定後移替増△減額(円)の合計,歳出予算現額(円)の合計,支出済歳出額(円)の合計,翌年度繰越額(円)の合計,不用額(円)の合計';
const HOSEI_HEAD = '令和5年度成立予算額(千円)の合計,補正要求追加額(千円)の合計,補正要求修正減少額(千円)の合計,補正要求差引額(千円)の合計,改令和5年度予算額(千円)の合計';
const G = '所管,組織,項コード,項名,目の行数';
const S = '所管,特別会計,勘定,項コード,項名,共管所管名,共管組織名,目の行数';

function write(year: number, file: string, text: string): void {
  const dir = path.join(tmp, 'mof-archive', String(year));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}
for (const y of YEARS) {
  // 一般会計: 項 010（政府案・補正・決算）、020（決算にだけある）。決算 010 の歳出予算額 = 改予算額 × 1000
  write(y, 'kou-general.csv', `${G},${AMT},前年度予算額(千円)の合計\n内閣府,本府,010,共通費,3,100,90\n`);
  write(y, 'kou-general-hosei.csv', `${G},${HOSEI_HEAD}\n内閣府,本府,010,共通費,1,100,10,-4,6,106\n`);
  write(y, 'kou-general-kessan.csv', `${G},${SETTLE_HEAD}\n内閣府,本府,010,共通費,3,106000,0,0,0,0,106000,100000,0,6000\n内閣府,本府,020,新しい項,1,50,0,0,0,0,50,50,0,0\n`);
  // 特別会計: 決算で同じ鍵の行が共管の組織ごとに複数
  write(y, 'kou-special.csv', `${S},${AMT},前年度予算額(千円)の合計\n内閣府,復興,,601,復興費,国,A,1,10,9\n`);
  write(y, 'kou-special-hosei.csv', `${S},${HOSEI_HEAD.replace('補正要求', '補正予定')}\n内閣府,復興,,601,復興費,国,A,1,10,0,0,0,10\n`);
  write(y, 'kou-special-kessan.csv', `${S},${SETTLE_HEAD.replace('流用等', '予算総則の規定による経費増額(円)の合計,流用等')}\n内閣府,復興,,601,復興費,国,甲,1,6000,0,0,0,0,0,6000,6000,0,0\n内閣府,復興,,601,復興費,国,乙,1,4000,0,0,0,0,0,4000,3000,1000,0\n`);
}
const request = new Map([[`${YEARS[0]}|kou-general:1`, { req: 95, reqPrev: 88, merged: false, publishers: ['内閣府'] }]]);

describe('buildLifecycle', () => {
  const r = buildLifecycle({ datasetDir: tmp, requestOfMofRow: request, sources: SOURCES });
  const y = YEARS[0]!;

  it('takes the union of the three stages as the 項 and records the stages each 項 is in', () => {
    const general = r.kous.filter(k => k.year === y && k.account === 'general');
    expect(general.map(k => [k.code, k.name, k.seenIn.join(',')])).toEqual([
      ['010', '共通費', 'request,budget,supp,settle'],
      ['020', '新しい項', 'settle'],
    ]);
  });

  it('keeps both the original value (string, unit) and the value in yen, and marks the 項 amounts as derived from the 目', () => {
    const k = r.kous.findIndex(x => x.year === y && x.account === 'general' && x.code === '010');
    const row = r.events.find(e => e[0] === k && e[5] === 'budget_amount')!;
    expect(row.slice(1)).toEqual(['budget', 'submitted', '', '', 'budget_amount', '100', '千円', 100000, 'derived', 'kou-general.csv:1', '目の合計（目の行 3）']);
    const settle = r.events.find(e => e[0] === k && e[5] === 'spent')!;
    expect(settle.slice(6, 9)).toEqual(['100000', '円', 100000]);
    expect(r.events.find(e => e[0] === k && e[5] === 'request_amount')!.slice(6, 10)).toEqual(['95', '千円', 95000, 'original']);
  });

  it('does not make a row for a stage a 項 is not in (no zero filling)', () => {
    const k = r.kous.findIndex(x => x.year === y && x.account === 'general' && x.code === '020');
    expect(new Set(r.events.filter(e => e[0] === k).map(e => e[1]))).toEqual(new Set(['settle']));
  });

  it('splits a 特別会計 settlement by the co-managing organisation instead of adding the rows', () => {
    const k = r.kous.findIndex(x => x.year === y && x.account === 'special');
    expect(r.kous.filter(x => x.year === y && x.account === 'special')).toHaveLength(1);
    const parts = r.events.filter(e => e[0] === k && e[5] === 'appropriation').map(e => [e[4], e[8]]);
    expect(parts).toEqual([['国|甲', 6000], ['国|乙', 4000]]);
  });

  it('counts the identities and the cross-stage equalities', () => {
    const c = (name: string, account: string) => r.checks.find(x => x.year === y && x.account === account && x.name === name);
    expect(c('supp_identity', 'general')).toMatchObject({ ok: 1, ng: 0 });
    expect(c('settle_current', 'general')).toMatchObject({ ok: 2, ng: 0 });
    expect(c('settle_unused', 'general')).toMatchObject({ ok: 2, ng: 0 });
    expect(c('enacted_eq_budget', 'general')).toMatchObject({ ok: 1, ng: 0 });
    expect(c('settle_eq_revised', 'general')).toMatchObject({ ok: 1, ng: 0 });
  });

  it('writes the difference between the 政府案 and the request as a derived value', () => {
    const k = r.kous.findIndex(x => x.year === y && x.account === 'general' && x.code === '010');
    expect(r.events.find(e => e[0] === k && e[5] === 'assessment_gap')!.slice(8, 10)).toEqual([5000, 'derived']);
  });

  describe('with a request-only 項', () => {
    const row = (o: Partial<LifecycleRequestOnlyRow>): LifecycleRequestOnlyRow => ({ y, kind: 'reqOnly', acct: 0, grp: '内閣府', min: '内閣府', sub: '', org: '本府', name: '要求だけの項', req: 70, reqPrev: 60, multiBook: false, publishers: ['内閣府'], ...o });
    const rr = buildLifecycle({ datasetDir: tmp, requestOfMofRow: request, sources: SOURCES, requestOnlyRows: [row({}), row({ kind: 'zero', name: '額0の項', req: 0, reqPrev: 0 }), row({ name: '額が読めない項', req: null })] });

    it('adds the 項 with only the request stage, keeps a request of 0 as a value, and skips a row without an amount', () => {
      const only = rr.kous.filter(k => k.requestOnly !== undefined && k.year === y);
      expect(only.map(k => [k.name, k.code, k.seenIn.join(','), k.requestOnly])).toEqual([['要求だけの項', '', 'request', 'reqOnly'], ['額0の項', '', 'request', 'zero']]);
      const i = rr.kous.findIndex(k => k.name === '額0の項');
      expect(rr.events.filter(e => e[0] === i).map(e => [e[1], e[5], e[8], e[9]])).toEqual([['request', 'request_amount', 0, 'original'], ['request', 'request_prev', 0, 'original']]);
    });

    it('does not change the 項 built from the 予算書', () => {
      expect(rr.kous.filter(k => k.requestOnly === undefined)).toEqual(r.kous);
    });
  });

  describe('with a request-only 項 that is the same 項 as a 予算書の項 of the same year', () => {
    // 予算書の「共通費」（前年度予算額 90）と、概算要求書だけにある「共通費等」（要求書の前年度予算額 90）: 同じ所属・前年度予算額が同じ・名前が近い
    const row = (o: Partial<LifecycleRequestOnlyRow>): LifecycleRequestOnlyRow => ({ y, kind: 'reqOnly', acct: 0, grp: '内閣府', min: '内閣府', sub: '', org: '本府', name: '共通費等', req: 95, reqPrev: 90, multiBook: false, publishers: ['内閣府'], ...o });
    const same = (rows: LifecycleRequestOnlyRow[]) => buildLifecycle({ datasetDir: tmp, requestOfMofRow: new Map(), sources: SOURCES, requestOnlyRows: rows });

    it('puts the request on the 予算書の項 instead of adding a request-only 項', () => {
      const d = same([row({})]);
      expect(d.kous.filter(k => k.requestOnly !== undefined)).toEqual([]);
      const i = d.kous.findIndex(k => k.year === y && k.account === 'general' && k.code === '010');
      expect(d.kous[i]!.seenIn).toContain('request');
      expect(d.kous[i]!.publishers).toEqual(['内閣府']);
      const e = d.events.find(x => x[0] === i && x[5] === 'request_amount')!;
      expect(e.slice(6, 10)).toEqual(['95', '千円', 95000, 'original']);
      expect(e[11]).toContain('年度内の突合');
      expect([...sameYearPairsOf(d)]).toEqual([[`${y}:general:request|内閣府||本府|共通費等`, d.kous[i]!.id]]);
    });

    it('keeps it a request-only 項 when the 前年度予算額 differs', () => {
      const d = same([row({ reqPrev: 91 })]);
      expect(d.kous.filter(k => k.requestOnly !== undefined).map(k => k.name)).toEqual(['共通費等']);
      expect(sameYearPairsOf(d).size).toBe(0);
    });
  });

  describe('years without a 予算書 or a settlement', () => {
    it('builds a year with no 予算書 only from the request documents, and keeps the stages the sources do not have out of the data', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-test2-'));
      try {
        fs.mkdirSync(path.join(dir, 'mof-archive', 'v'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'mof-archive', 'v', 'kou-general.csv'), `${G},${AMT},前年度予算額(千円)の合計\n内閣府,本府,010,共通費,3,100,90\n`);
        fs.writeFileSync(path.join(dir, 'mof-archive', 'v', 'kou-special.csv'), `${S},${AMT},前年度予算額(千円)の合計\n`);
        const sources: LifecycleSource[] = [{ year: 2025, budget: 'v', supp: {}, settle: {} }, { year: 2027, budget: null, supp: {}, settle: {} }];
        const rows = requestOnlyFromRequestKou(
          [
            { request_name: '共通費', acct: 'general', ministry: '内閣府', org: '本府', account: '', sub: '', request_amount: '120', previous_amount: '100', request_source: 'www.cao.go.jp__a.pdf' },
            { request_name: '共通費', acct: 'general', ministry: '内閣府', org: '本府', account: '', sub: '', request_amount: '90', previous_amount: '100' },
            { request_name: '特会の項', acct: 'special', ministry: '財務省', org: '', account: '年金', sub: '基礎', request_amount: '0', previous_amount: '' },
          ],
          2027,
        );
        const d = buildLifecycle({ datasetDir: dir, requestOfMofRow: new Map(), requestOnlyRows: rows, sources });
        expect(d.kous.map(k => [k.year, k.account, k.name, k.requestOnly ?? '', k.seenIn.join(',')])).toEqual([
          [2025, 'general', '共通費', '', 'budget'],
          [2027, 'general', '共通費', 'noBudget', 'request'],
          [2027, 'special', '特会の項', 'noBudget', 'request'],
        ]);
        // 同じ項が複数の書に載るときは、最も大きい額。読めない前年度予算額は、行を作らない（0 にしない）
        expect(d.events.filter(e => e[1] === 'request').map(e => [e[0], e[5], e[8]])).toEqual([[1, 'request_amount', 120000], [1, 'request_prev', 100000], [2, 'request_amount', 0]]);
        expect(d.events.some(e => e[1] === 'supp' || e[1] === 'settle')).toBe(false);
        // 要求所管は、要求書の行の公開元から（書の slug の先頭）。予算書の項には付かない
        expect(d.kous.map(k => k.publishers ?? null)).toEqual([null, ['内閣府'], null]);
        // 概算要求だけの年度の前年度予算額（要求書の値）で、前の年度の政府案の額と比べる
        expect(d.links.filter(l => l.from >= 0 && l.to >= 0).map(l => [l.evidence.join(';'), l.amount])).toEqual([['same_name_other_code;prev_amount_eq_budget', 'eq_budget']]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});

describe('過去年度（財務省の CSV だけ。概算要求書なし）と複数回の補正', () => {
  const hist = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-history-'));
  afterAll(() => fs.rmSync(hist, { recursive: true, force: true }));
  const put = (file: string, text: string): void => {
    const dir = path.join(hist, 'mof-archive', '2017');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const H1 = '所管,組織,項コード,項名,目の行数,平成29年度成立予算額(千円)の合計,補正要求追加額(千円)の合計,補正要求修正減少額(千円)の合計,補正要求差引額(千円)の合計,改平成29年度予算額(千円)の合計';
  // 当初: 010・020。補正 第 1 回: 010 だけ（+10）。第 2 回: 010（成立 = 第 1 回の改）と 030（新しい項）。020 は第 1 回にも第 2 回にも無い
  put('kou-general.csv', `${G},平成29年度要求額(千円)の合計,前年度予算額(千円)の合計\n内閣府,本府,010,共通費,3,100,90\n内閣府,本府,020,別の項,1,40,40\n`);
  put('kou-general-hosei.csv', `${H1}\n内閣府,本府,010,共通費,1,100,10,0,10,110\n内閣府,本府,040,第 1 回だけの項,1,5,1,0,1,6\n`);
  put('kou-general-hosei-2.csv', `${H1}\n内閣府,本府,010,共通費,1,110,0,-5,-5,105\n内閣府,本府,030,新しい項,1,0,7,0,7,7\n`);
  put('kou-special.csv', `${S},平成29年度予定額(千円)の合計,前年度予算額(千円)の合計\n`);
  const sources: LifecycleSource[] = [{ year: 2017, root: 'history', budgetVersion: 'unconfirmed', budget: '2017', supp: { general: '2017' }, settle: {} }];
  const r = buildLifecycle({ datasetDir: tmp, historyDir: hist, requestOfMofRow: new Map(), sources });
  const idx = (code: string): number => r.kous.findIndex(k => k.code === code);

  it('reads the 平成 columns, marks the budget version as unconfirmed, and has no request stage', () => {
    const e = r.events.find(x => x[0] === idx('010') && x[5] === 'budget_amount')!;
    expect(e.slice(1, 3)).toEqual(['budget', 'unconfirmed']);
    expect(e[10]).toBe('history:2017/kou-general.csv:1');
    expect(r.events.some(x => x[1] === 'request')).toBe(false);
  });

  it('uses, for each 項, the last round that has it, and says which round', () => {
    const rev = (code: string) => r.events.find(x => x[0] === idx(code) && x[5] === 'revised_amount')!;
    expect([rev('010')[8], rev('010')[10], rev('010')[11]]).toEqual([105000, 'history:2017/kou-general-hosei-2.csv:1', '目の合計（目の行 1）。補正は年度に 2 回、この項が載る最後の回は第 2 回']);
    expect(rev('030')[8]).toBe(7000);
    expect(rev('040')[10]).toBe('history:2017/kou-general-hosei.csv:2'); // 第 1 回にだけある項は、その回の行
    expect(r.events.some(x => x[0] === idx('020') && x[1] === 'supp')).toBe(false); // どの回にも無い項は補正の値を作らない
  });

  it('checks that the next round starts from the previous round\'s revised amount, and the first round against the budget', () => {
    const c = (name: string) => r.checks.find(x => x.year === 2017 && x.account === 'general' && x.name === name);
    expect(c('supp_chain')).toMatchObject({ ok: 1, ng: 0 });
    expect(c('enacted_eq_budget')).toBeUndefined(); // 第 1 回の行が最後の回でない項（010）は比べない。040 は当初に無い
  });
});

describe('決算の CSV に「予算決定後移替増△減額」の列が無い年度（FY2016 の一般会計）', () => {
  const hist = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-no-transfer-'));
  afterAll(() => fs.rmSync(hist, { recursive: true, force: true }));
  const dir = path.join(hist, 'mof-archive', '2016');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'kou-general.csv'), `${G},平成28年度要求額(千円)の合計,前年度予算額(千円)の合計\n内閣府,本府,010,共通費,1,100,90\n`);
  fs.writeFileSync(path.join(dir, 'kou-special.csv'), `${S},平成28年度予定額(千円)の合計,前年度予算額(千円)の合計\n`);
  // 列: 歳出予算額・前年度繰越額・予備費使用額・流用等増△減額・歳出予算現額・支出済歳出額・翌年度繰越額・不用額（移替の列が無い）
  fs.writeFileSync(path.join(dir, 'kou-general-kessan.csv'), '所管,組織,項コード,項名,目の行数,歳出予算額(円)の合計,前年度繰越額(円)の合計,予備費使用額(円)の合計,流用等増△減額(円)の合計,歳出予算現額(円)の合計,支出済歳出額(円)の合計,翌年度繰越額(円)の合計,不用額(円)の合計\n内閣府,本府,010,共通費,1,100000,5000,0,-1000,104000,100000,3000,1000\n');
  const sources: LifecycleSource[] = [{ year: 2016, root: 'history', budgetVersion: 'unconfirmed', budget: '2016', supp: {}, settle: { general: '2016' } }];
  const r = buildLifecycle({ datasetDir: tmp, historyDir: hist, requestOfMofRow: new Map(), sources });

  it('still checks 歳出予算現額 without the missing column', () => {
    const c = (name: string) => r.checks.find(x => x.year === 2016 && x.account === 'general' && x.name === name);
    expect(c('settle_current')).toMatchObject({ ok: 1, ng: 0 });
    expect(c('settle_unused')).toMatchObject({ ok: 1, ng: 0 });
    expect(r.events.some(x => x[5] === 'transfer')).toBe(false);
  });
});
