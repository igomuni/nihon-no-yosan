import { describe, expect, it } from 'vitest';
import { EMPTY_PAYEE_LISTS, isAnonymousLabel, isMunicipality, isNonPersonalName, isSearchablePerson, judgePayeeName, payeeCore, personParts, type PayeeNameLists } from './payee-name.ts';

// 人の名前は、すべて架空のもの
const lists: PayeeNameLists = { municipalities: new Set(['高山市', '岐阜県高山市', '新温泉町', '兵庫県新温泉町']), reviewed: new Set(['アサヒ堂', '見本陶器店']), maskedPlaces: [] };
const action = (n: string, known = false, hasCorp = false): string => judgePayeeName(n, lists, known, hasCorp).action;
const persons = (n: string): string[] => personParts(n).map(p => p.person);

describe('payeeCore', () => {
  it('うしろの注記を除く', () => {
    expect(payeeCore('見本協議会(岐阜県)')).toBe('見本協議会');
    expect(payeeCore('山田太郎 ほか3名')).toBe('山田太郎');
    expect(payeeCore('山田太郎【通訳】')).toBe('山田太郎');
    expect(payeeCore('(その他)')).toBe('(その他)');
  });
});

describe('isMunicipality', () => {
  it('都道府県名・郡名・長・注記が付いていても当たる', () => {
    for (const n of ['高山市', '岐阜県高山市', '岐阜県 高山市', '高山市(岐阜県)', '高山市長', '兵庫県美方郡新温泉町', '北海道', '岐阜県知事']) expect(isMunicipality(n, lists.municipalities)).toBe(true);
  });
  it('一覧に無い「〇〇市」は当たらない', () => {
    expect(isMunicipality('見本市', lists.municipalities)).toBe(false);
  });
});

describe('isAnonymousLabel', () => {
  it('公開元が匿名にした名前', () => {
    for (const n of ['個人A', '個人 b', '委員B', 'A社', '会社A', '講師3', '土地所有者イ', '個人A~J', '個人B・C', 'A', '○○○○', '国立大学法人A']) expect(isAnonymousLabel(n)).toBe(true);
  });
  it('姓名・2 字の略号は当たらない', () => {
    for (const n of ['山田太郎', '見本 花子', 'AB', 'Taro Mihon']) expect(isAnonymousLabel(n)).toBe(false);
  });
});

describe('isNonPersonalName', () => {
  it('団体・集計・役割の語', () => {
    for (const n of ['見本地域協議会', '見本コンソーシアム', '見本刑務所', '在見本国日本大使館', 'Mihon Holdings Ltd', '委員等旅費', '見本労働局に対する示達', '外部有識者', '見本商会', '(株)見本']) expect(isNonPersonalName(n, lists)).toBe(true);
  });
  it('姓名と、姓名が入りうる屋号は、決められないものとして当たらない', () => {
    for (const n of ['山田太郎', '山田 太郎', 'Taro Mihon', 'タロウ・ミホン', '山田太郎商店', '山田太郎デザイン室', '売店 山田太郎商店']) expect(isNonPersonalName(n, lists)).toBe(false);
  });
  it('読んで確かめた名前は、規則で決められなくても当たる', () => {
    expect(isNonPersonalName('アサヒ堂', lists)).toBe(true);
    expect(isNonPersonalName('アサヒ堂', EMPTY_PAYEE_LISTS)).toBe(false);
    expect(isNonPersonalName('見本陶器店', lists)).toBe(true);
  });
});

describe('personParts', () => {
  it('肩書きのうしろの姓名', () => {
    expect(persons('見本協会 会長 山田太郎')).toEqual(['山田太郎']);
    expect(persons('見本協会 会長山田太郎')).toEqual(['山田太郎']);
    expect(persons('学校法人見本学園 理事長 山田 太郎')).toEqual(['山田 太郎']);
    expect(persons('弁護士 山田太郎ほか2名')).toEqual(['山田太郎']);
  });
  it('組織名のうしろの姓名', () => {
    expect(persons('見本大学 山田 太郎')).toEqual(['山田 太郎']);
    expect(persons('(有)見本 山田太郎')).toEqual(['山田太郎']);
  });
  it('かっこの中の姓名と肩書き、2 人いる形', () => {
    expect(persons('見本大学(山田太郎教授)例示大学(鈴木花子准教授)')).toEqual(['山田太郎', '鈴木花子']);
  });
  it('支店・役職・地名は、姓名とみなさない', () => {
    for (const n of ['(株)見本 東京支店', '見本県 会計管理者', '株式会社長崎見本', '見本公団 理事長', '見本協会 支部長', '見本管理事業', '見本代理事務所']) expect(persons(n)).toEqual([]);
  });
});

describe('judgePayeeName', () => {
  it('団体・自治体・匿名の名前は残し、姓名と、決められない名前は伏せる', () => {
    expect(['高山市', '個人A', '見本地域協議会', 'アサヒ堂'].map(n => action(n))).toEqual(['keep', 'keep', 'keep', 'keep']);
    expect(['山田太郎', '山田 太郎(見本大学)', 'Taro Mihon', '見本', '山田太郎商店'].map(n => action(n))).toEqual(['mask', 'mask', 'mask', 'mask', 'mask']);
  });
  it('姓名の入った組織名は、姓名だけ伏せる（法人番号のある行も）', () => {
    const j = judgePayeeName('見本協会 会長 山田太郎', lists, false, false);
    expect(j).toEqual({ action: 'part', persons: [{ person: '山田太郎', index: 8 }] });
    expect(action('見本協会 会長 山田太郎', true, true)).toBe('part');
  });
  it('注記の姓名は伏せ、注記の事業名・地名は残す。法人番号のある行の注記は見ない', () => {
    expect(judgePayeeName('見本企画(山田太郎)', lists, false, false).persons).toEqual([{ person: '山田太郎', index: 5 }]);
    expect(action('見本協会(複数契約)')).toBe('keep');
    expect(action('見本協会(高山市)')).toBe('keep');
    expect(action('見本企画(山田太郎)', true, true)).toBe('keep');
  });
  it('団体と分かっている名前は、規則で決められなくても残す', () => {
    expect(action('見本', true)).toBe('keep');
  });
});

describe('isSearchablePerson', () => {
  it('人の名前の形か、長い名前だけを、自由記述で探す', () => {
    for (const n of ['山田太郎', '山田 太郎(見本大学)', 'Taro Mihon', 'タロウ・ミホン', 'オフィス見本 太郎']) expect(isSearchablePerson(n)).toBe(true);
    for (const n of ['見本', '泉', 'AB', 'Mihon', 'ミホン']) expect(isSearchablePerson(n)).toBe(false);
  });
});
