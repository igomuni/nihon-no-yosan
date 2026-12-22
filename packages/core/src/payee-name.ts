/**
 * 支出先の名前を、出してよいもの（団体・自治体・公開元が匿名にした名前・集計や費目）と、個人名の可能性があるものに分ける。仕様: docs/guides/rs-spend.md
 *
 * 出してよいと言えるものだけを残し、どちらとも言えない名前は伏せる側に入れる（個人名を当てる判定ではない）。
 * 名前は NFKC にして前後の空白を除いたもの（`normalizeRsText`）を渡す。
 */

/** 判定に使う、名前の一覧（`datasets/payee-names/`） */
export interface PayeeNameLists {
  /** 市区町村の名前（「高山市」「岐阜県高山市」の両方の形） */
  municipalities: ReadonlySet<string>;
  /** 規則では決まらないが、読んで、個人名でないと確かめた名前 */
  reviewed: ReadonlySet<string>;
  /** 規則では見つからない人の名前のある場所（読んで見つけたもの） */
  maskedPlaces: readonly MaskedPlace[];
}
/** 人の名前のある場所。名前は持たず、伏せたあとの文だけを持つ */
export interface MaskedPlace {
  column: '支出先名' | '自由記述' | '所在地';
  /** この法人番号の行だけに当てる。空なら、どの行にも */
  corp: string;
  /** 伏せたあとの、セルの全部の文（伏せた所に `REDACT_MARK`） */
  masked: string;
}
export const EMPTY_PAYEE_LISTS: PayeeNameLists = { municipalities: new Set(), reviewed: new Set(), maskedPlaces: [] };

const PREFECTURES = new Set(
  '北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(' '),
);

/** 名前のうしろの注記（「（岐阜県）」「【通訳】」「ほか3名」「等」など）を除く。全部が注記なら、元のまま */
export function payeeCore(name: string): string {
  let s = name.trim();
  for (;;) {
    const t = s
      .replace(/\s*(?:\([^()]*\)|【[^【】]*】|\[[^[\]]*\]|<[^<>]*>)$/u, '')
      .replace(/\s*(?:ほか|他|外)\s*[0-9]*\s*(?:名|人|件|者|社|団体|先|相手先|カ国|か国|箇所|市町村|県)?(?:分)?$/u, '')
      .replace(/(?<=.)\s*(?:等|など|ら)$/u, '')
      .trim();
    if (t === '' || t === s) return s;
    s = t;
  }
}

/** 都道府県・市区町村（都道府県名・郡名が前に付く形、「知事」「市長」が付く形、うしろに注記の付く形も） */
export function isMunicipality(name: string, municipalities: ReadonlySet<string>): boolean {
  const s = payeeCore(name).replace(/\s+/gu, '');
  if (municipalities.has(s) || PREFECTURES.has(s) || (s.endsWith('知事') && PREFECTURES.has(s.slice(0, -2)))) return true;
  const noPref = s.replace(/^(?:北海道|東京都|京都府|大阪府|[^都道府県]{2,3}県)/u, '');
  if (municipalities.has(noPref)) return true;
  if (s.endsWith('長') && municipalities.has(noPref.slice(0, -1))) return true;
  const noGun = noPref.replace(/^[^郡]{1,5}郡/u, '');
  return noGun !== noPref && municipalities.has(noGun);
}

/** 匿名の記号（個人A、委員 b、講師(3)、土地所有者イ） */
const MARK = String.raw`(?:[A-Za-z]{1,2}|[ア-ン]|[0-9]{1,3}|[甲乙丙丁]|[①-⑳]|[○〇●×△□]+)`;
/** 匿名の記号の前に来る語（人・団体の種類） */
const ROLE = String.raw`(?:個人|個人名|氏名|委員|員|者|人|師|士|家|主|官|吏|農|長|生|客|会社|企業|社|店|所|館|園|院|校|大学|病院|機関|団体|組織|法人|組合|協会|会|体|グループ|業者|支店|商店|工場|市|町|村|区|県|国|自治体|市区町村|都道府県|班|課|室|係|先|隊|局|署|銀行|事業|案件|件|セグメント|プレス|レストラン|ホテル|アドバイザー|コーディネーター|デザイナー|コンサルタント|オペレーター|ドライバー|スタッフ|メディア|シンクタンク|コンソーシアム|チーム|サークル|大使|特使|参与|教授|博士|青年|戸|宅)`;
const ANON_ROLE_MARK = new RegExp(String.raw`${ROLE}[\s(\[【・.\-]*${MARK}[)\]】]?(?:氏|さん|様|社)?$`, 'u');
const ANON_MARK_ROLE = new RegExp(String.raw`^${MARK}\s*(?:氏|さん|様|${ROLE})$`, 'u');
const ANON_BARE = new RegExp(String.raw`^[(\[【]?${MARK}[)\]】]?$`, 'u');
/** 記号の並び（個人A~J、個人B・C、個人D6、個人か） */
const MARKS = String.raw`(?:[A-Za-z]{1,2}(?:[0-9]{1,2}|-[0-9]{1,2})?|[ぁ-んア-ン]|[0-9]{1,3})`;
const ANON_LIST = new RegExp(String.raw`(?:個人|個人事業主|委員|出張者|出張|有識者|講師|非常勤|等)\s*${MARKS}(?:[\s,、.・~&\-]+(?:個人)?${MARKS})*$`, 'u');
/** 注記が「個人A」だけの名前（文化交流使（個人D）） */
const ANON_NOTE = new RegExp(String.raw`\((?:個人|出張者|講師|委員|有識者)\s*${MARKS}\)$`, 'u');
const ANON_WORD = /[○〇●×△□＊*]{2,}|非公表|非公開|匿名|不開示/u;
/** 公開元が匿名にした名前 */
export function isAnonymousLabel(name: string): boolean {
  const s = payeeCore(name);
  // 「AB」のような 2 字だけの略号は、組織の略称とも頭文字とも読めるので、ここでは残さない
  if (/^[A-Za-z]{2}$/u.test(s)) return false;
  return ANON_ROLE_MARK.test(s) || ANON_LIST.test(s) || ANON_NOTE.test(name) || ANON_MARK_ROLE.test(s) || ANON_BARE.test(s) || ANON_BARE.test(name) || ANON_WORD.test(name);
}

/** 集計を示す語 */
const AGGREGATE = /受給者|被保険者|患者|生徒|学生|児童|世帯|国民|職員|従業員|労働者|事業者|利用者|申請者|対象者|その他|まとめ|各種|多数|個人$/u;
/** 費目・事務の処理・人の集まりを示す語で終わる */
const AGGREGATE_END =
  /(?:費|旅費|謝金|賃金|給与|手当|料|交付金|補助金|負担金|分担金|拠出金|出資金|退職金|返済|借入金|経費|経理|勘定|示達|支出委任|官吏|特別会計|一般会計|未定|未決|未契約|調査中|集計中|選定中|確認中|同上|該当なし|実績(?:なし|無し)|出席者|構成員|参加者|受講者|修了生|入校者|受賞者|遺族|難民|農家|農業者|漁業者|生産者|所有者|地権者|業者|企業|会社|代理店|事業主|組織|本人|[0-9]+(?:名|人|件|者|社|団体)分?)$/u;
/** 役割の語。姓に続けて書かれうる（「〇〇委員」）ので、一般の語だけが前に付くときに限る */
const ROLE_ONLY =
  /^(?:外部|部外|現地|海外|国内|国外|外国人|契約|顧問|審査|選考|考査|検討会?|会議|国家試験|試験|出席|臨時|非常勤|事務|研究|日本語|専門|各|等|招へい|推進|評価|指定|民間|個人|複数|通訳|翻訳|調査|政策|広報|相談|窓口|案内|研修|学識|訪日|破産管財人|資金前渡|消費税転嫁阻害表示|サイバー|国際平和協力|[\s・,、の])*(?:委員|講師|出張者?|有識者|専門家|弁護士|補助員|補佐員|調査員|専門員|相談員|案内員|推進員|指導員|通訳者?|通訳人|翻訳者|研究者|研究員|消費者|民間|役員|職員|パネリスト|コンサルタント|使用者)$/u;
/** 金額や執行の状況だけが書かれたもの */
const STATUS_TEXT = /^\(?支出(?:額|先)?\s*[0-9.,]+\s*百?万?円\)?$|執行実績|非公開としている|該当なし|^N\/A$/u;

/** 組織を示す語で終わる */
const ORG_END =
  /(?:会|会議|会計|局|庁|機関|事務所|事業所|営業所|出張所|研究所|製作所|工業所|鉄工所|販売所|給食所|診療所|相談所|保健所|検疫所|試験所|測候所|裁判所|刑務所|拘置所|発電所|変電所|造船所|印刷所|役所|役場|会議所|試験場|市場|会場|劇場|議場|競技場|牧場|農場|工場|支店|本店|商店|売店|飯店|書店|具店|器店|材店|酒店|専門店|直売店|免税店|所在店|店街|本部|支部|部会|本社|支社|公社|団|団体|法人|会社|商会|大学|大学院|学校|高校|学園|学院|少年院|学部|研究科|研究院|科学院|病院|医院|クリニック|薬局|機構|センタ[ー-]|組合|連合|連盟|同盟|漁連|農協|漁協|政府|共同体|企業体|事業体|提案体|研究体|作業体|JV|コンソーシアム|プラットフォーム|ネットワーク|プロジェクト|グループ|クラブ|倶楽部|サークル|チーム|アカデミー|フォーラム|ミュージアム|システムズ?|サービス|ホテル|レストラン|カフェ|ツアー|ツーリスト|トラベル|旅行社|新聞社|出版社|通信社|放送局|公民館|会館|旅館|図書館|美術館|博物館|資料館|記念館|公館|日本館|幼稚園|保育園|公園|庭園|農園|茶園|動物園|水族館|銀行|金庫|基金|公庫|公団|公司|代表部|管理室|事務室|研究室|相談室|総務課|会計課|(?:国防|空軍|陸軍|海軍|農水|国交|経産|財務|内務|環境本|各府|外務)省|(?:米|豪|英|タイ|空|陸|海)軍|総務課|会計課|経理課|事業|開発|工業|鉱業|林業|農業|漁業|建設|産業|興業|興産|商事|工務店|印刷|新聞|放送|出版|水産|食品|物産|物流|石油|石材|木材|運輸|運送|交通|航空|航測|観光|鉄道|電力|電気|電機|電設|設備|整備|設計|企画|計画|構築|工事|測量|測地|鑑定|技研|工房|工芸|写真館|ラボ|オフィス|スタジオ|デザイン|支援|推進|業務|管理|保存|販売|保険|証券|リース|レンタカー|タクシー|バス|コンサルタンツ?|コンサルティング|コミュニケーションズ?|エンジニアリング|エネルギー|テクノロジー|ソリューションズ?|ジャパン|インターナショナル|コーポレーション|ホールディングス|カンパニー|リミテッド|トレーディング|(?:組合|協会|法人|会|改良区)理事長|会計管理者|公営企業管理者|空港|道路|地区|集落|漁港|港湾|神社|八幡宮|条約|協定|拠点|特区|消防隊|音楽隊|方面隊|警察|県警|税務署|警察署|消防署|労働基準監督署|森林管理署|建設部|設計部|麻薬取締部|青年部|女性部|事業部|営業部|総務部|都道府県|市町村|自治体)$/u;
/** 1 字の語尾でも組織を示すもの。「〇園」「〇所」は姓名にもあるので、5 字以上に限る */
const ORG_END_SHORT = /^.{4,}(?:社|店|館|園|院|校|所|場|室|課|係|区|署|省|組|寺)$/u;
/**
 * 漢字の並びに「店」「グループ」「設計室」などが付く屋号。「姓名＋商店」「姓名＋グループ」のように、代表者の姓名がそのまま入ることがあり、
 * 地名・品目と文字だけでは分けられないので、一覧（`reviewed`）に無ければ伏せる。会社の形の語（株式会社など）を含むものは、ここには入らない
 */
const NAMED_SHOP =
  /(?:^|\s|売店)(?:[\p{Script=Han}々ヶ]{4,}(?<!支|本|書|代理|所在|飯|酒|百貨|売|専門|工務)店|[\p{Script=Han}々ヶ]{3,}(?:・\p{Script=Han}+)?(?:グループ|デザイン室|設計室|酒造場))$/u;
/** 府省・在外公館などの書き方 */
const ORG_FORM = /^在.{1,20}(?:大|総|大使館|総領事館|領事館|代表部|公館|事務所)$|本官[0-9]|(?:株式|有限|合同|合資|合名)会社|\((?:株|有|独|社|財|学|福|医|特|特非|特活|一社|一財|公社|公財|農|名|資|合|同|股|NPO)\)|(?:社団|財団|行政|学校|医療|福祉|宗教|特定非営利活動|特定活動|NPO)法人|有限公司|共同企業体|設計共同体/u;
/** 外国の組織を示す英語などの語（語として単独で出てくるもの。前後が文字・数字・_ のときは当たらない） */
const FOREIGN_ORG =
  /(?<![\p{L}\p{N}_])(?:Inc|Ltd|Ltda|Corp|Corporation|LLC|LLP|PLC|Pty|Pte|Sdn|Bhd|GmbH|S\.?A\.?S?|SARL|S\.?R\.?L|B\.?V|N\.?V|AG|Co|Company|Limited|Group|Holdings?|University|College|School|Academy|Institut[eo]?|Institutes|Bank|Organi[sz]ation|Association|Foundation|Federation|Society|Ministry|Department|Agency|Authority|Embassy|Programme|Program|Project|Fund|Trust|Council|Union|Nations|Commission|Committee|Conference|Convention|Forum|Alliance|Initiative|Network|Centre|Center|Laborator(?:y|ies)|Hospital|Clinic|Museum|Library|Gallery|Theat(?:re|er)|Hotel|Hotels|Inn|Resort|Restaurant|Cafe|Catering|Travel|Tours?|Taxi|Limousines?|Rent|Rental|Rentals|Airlines?|Airways|Airport|Logistics|Transport(?:ation)?|Shipping|Cargo|Press|Printing|Print|Media|News|Times|Publishing|Studios?|Design|Services?|Systems?|Solutions?|Technolog(?:y|ies)|Consulting|Consultants?|Partners|Associates|Advisory|Engineering|Construction|Architects?|Electric|Energy|Industries|Trading|Enterprises?|International|Global|Office|Store|Shop|Supermarket|Insurance|Security|Software|Communications?|Marketing|Events?|Festival|Expo|Research)(?![\p{L}\p{N}_])/iu;

/** 人の名前の形（姓＋名。間の空白は、あっても無くてもよい） */
const PERSON = String.raw`[\p{Script=Han}々ヶケノ]{1,4}\s*[\p{Script=Han}々ヶぁ-んァ-ヴー]{1,4}`;
/** 姓と名の間に空白のある、人の名前の形 */
const PERSON_SPACED = String.raw`[\p{Script=Han}々ヶ]{1,3}\s+[\p{Script=Han}々ヶぁ-んァ-ヴー]{1,4}`;
/** 肩書き */
const TITLE = String.raw`(?:会長|理事長|代表理事|常務理事|専務理事|(?<!管)理事(?!業|務)|代表取締役社長|代表取締役|取締役|(?<!会)社長|学長|総長|院長|校長|園長|(?<!療養)所長|館長|施設長|委員長|座長|支店長|支部長|本部長|部長|課長|事務局長|事務長|局長|市長|町長|村長|区長|知事|企業長|会計管理者|代表管理者|管理者|代表者?|教授|准教授|講師|弁護士|弁理士|公認会計士|税理士|司法書士|行政書士|土地家屋調査士|不動産鑑定士|建築士|事務官|技官|官吏|管財人|代理人)`;
const TAIL = String.raw`(?:\s*(?:氏|様|代理人|分))?(?:\s*(?:ほか|他|外)\s*[0-9]*\s*(?:名|人)?.*|\s*等)?(?:\s*\([^()]*\))?\)?`;
const TITLED = new RegExp(String.raw`(?<=^|[\s\p{L}\p{N}・、()])(?<title>${TITLE})[\s・]*(?<person>${PERSON})(?=${TAIL}$|\s+代理人)`, 'u');
/** 組織名のうしろに、姓と名が空白で分かれて続く（「〇〇大学 姓 名」「〇〇（株）姓 名」） */
const AFTER_ORG = new RegExp(String.raw`(?<=(?:大学|大学院|高専|研究所|研究科|学部|病院|\S+センター|事務所|\S+株式会社|\S+\(株\)|\S+\(有\)|\S+有限会社|\S協会|委員会|協議会|企画|デザイン|売店|工業所|建設|造園|[^\s)]{2,}(?<!株式会社|有限会社|法人)\s)\s*)(?<person>${PERSON_SPACED})(?=${TAIL}$)`, 'u');
/** 会社名のうしろに空白を置いて、漢字 4 字の姓名が続く（「（有）〇〇 姓名」。支店名は `NOT_PERSON` で除く） */
const AFTER_CORP = /(?<=(?:\((?:株|有|名|資)\)|(?:株式|有限|合同)会社)[^\s()、,]+\s+)(?<person>[\p{Script=Han}々ヶ]{4})$/u;
/** 中国語圏の会社名のうしろに、姓名が続く */
const AFTER_CN = /(?<=公司)(?<person>\p{Script=Han}{2,4})$/u;

/** かっこの中の「姓名教授」「姓名氏」 */
const BEFORE_TITLE = /(?<=[(、,・])(?<person>\p{Script=Han}{2,6}?)(?=(?:特任|専任|名誉|客員|准)?(?:教授|助教|講師)(?:[)、,・]|$)|氏[)、,・])/u;

/** 人の名前の形をしているが、名前ではない語（肩書きや組織名のうしろに来るもの） */
const NOT_PERSON = new RegExp(
  String.raw`^(?:株式会社|有限会社|一般|協会|務|報業|事務所|法人|団体|独立|国立|日本|休暇村|第[一二三四五六七八九十])|会社|年度|取締役|執行役|理事|組合長|局長|社長|所長|管理者|准教授|教授|補佐|代行|代理|引落|事務所|${ORG_END.source}|${AGGREGATE_END.source}|(?:業|等|者|分|料|員|部|科|連|先|市|県|府|海道|町|村|島|寮|園|組|支所|支点|市長|町長|村長|区長|知事|弁護士|旅籠|道場|亭|荘|楼|堂|屋|建|地方|東京|大阪|京都|名古屋|札幌|仙台|福岡|広島|出張|電鉄|ネット|テクノス|振興|介護口|千葉大額|製菓|鮮魚|商会|分室)$`,
  'u',
);

/** 組織名や肩書きのうしろに付いた、人の名前の部分（前から順）。無ければ空 */
export function personParts(name: string): { person: string; index: number }[] {
  const out: { person: string; index: number }[] = [];
  for (const re of [BEFORE_TITLE, TITLED, AFTER_ORG, AFTER_CORP, AFTER_CN]) {
    const m = re.exec(name);
    const raw = m?.groups?.['person'];
    if (!m || !raw || /\((?:株|有)\)$/u.test(name)) continue;
    const lead = new RegExp(`^${TITLE}\\s*`, 'u').exec(raw)?.[0].length ?? 0;
    const person = raw.slice(lead).replace(/\s*(?:氏|様|分)$/u, '').trimEnd();
    if (person === '' || NOT_PERSON.test(person.replace(/\s+/gu, ''))) continue;
    const index = m.index + m[0].length - raw.length + lead;
    out.push({ person, index });
    // 「総長 姓名 代理人 事務長 姓名」のように、うしろにもう 1 人いる形
    const rest = index + person.length;
    for (const p of personParts(name.slice(rest))) out.push({ person: p.person, index: rest + p.index });
    break;
  }
  return out;
}

/** うしろの注記によく出る、名前でない語 */
const NOTE_WORD = /随契|随意|競争|入札|契約|複数|公表|共同|代表|実施|繰越|変更|予定|補助|事業|業務|調査|担当|顧問|自治体|宗教|会員|職員|専門|地域|南部|北部|東部|西部|南アフリカ|南スーダン|在外|本省|支出|通訳|派遣|受入|取得|球場|米軍|米国|共和国|アメリカ|研$|省$|軍$|支庁$/u;
/** 注記（かっこの中）の、人の名前とも読める漢字の語。「〇〇（姓名）」のように、商店の代表者の氏名などが書かれることがある */
function personLikeNotes(name: string, lists: PayeeNameLists): { person: string; index: number }[] {
  const out: { person: string; index: number }[] = [];
  for (const m of name.matchAll(/(?<=[([【])[^()[\]【】]*(?=[)\]】])/gu)) {
    const s = m[0].trim();
    if (!new RegExp(`^${PERSON}$`, 'u').test(s) || [...s.replace(/\s/gu, '')].length < 3 || /^[ァ-ヴー]+$/u.test(s)) continue;
    if (NOTE_WORD.test(s) || NOT_PERSON.test(s) || AGGREGATE.test(s) || isMunicipality(s, lists.municipalities) || isAnonymousLabel(s)) continue;
    out.push({ person: m[0], index: m.index });
  }
  return out;
}

/** 名前の文字だけを見て、個人名でないと言えるか（人の名前とも読める注記は、見ない） */
export function isNonPersonalName(name: string, lists: PayeeNameLists): boolean {
  if (lists.reviewed.has(name) || isAnonymousLabel(name) || isMunicipality(name, lists.municipalities)) return true;
  if (STATUS_TEXT.test(name) || ORG_FORM.test(name) || /その他|不用額/u.test(name)) return true;
  const s = payeeCore(name);
  if (NAMED_SHOP.test(s)) return false;
  return AGGREGATE.test(s) || AGGREGATE_END.test(s) || ROLE_ONLY.test(s) || ORG_END.test(s) || ORG_END_SHORT.test(s) || FOREIGN_ORG.test(s);
}

export interface PayeeJudgement {
  /** keep: そのまま出す。part: 人の名前の部分だけ伏せる。mask: 全部伏せる */
  action: 'keep' | 'part' | 'mask';
  /** 伏せる部分（part のとき。前から順） */
  persons: { person: string; index: number }[];
}

/**
 * 支出先の名前を、どう出すか決める。
 * @param known 団体の名前と分かっている（法人番号のある行の名前など）
 * @param hasCorpNumber その行に法人番号がある（注記は見ない）
 */
export function judgePayeeName(name: string, lists: PayeeNameLists, known: boolean, hasCorpNumber: boolean): PayeeJudgement {
  if (lists.reviewed.has(name)) return { action: 'keep', persons: [] };
  const parts = personParts(name);
  const notes = hasCorpNumber ? [] : personLikeNotes(name, lists).filter(n => !parts.some(p => p.index < n.index + n.person.length && n.index < p.index + p.person.length));
  const persons = [...parts, ...notes].sort((a, b) => a.index - b.index);
  if (known || hasCorpNumber || isNonPersonalName(name, lists) || (parts.length > 0 && parts.every(p => p.index > 0))) return { action: persons.length > 0 ? 'part' : 'keep', persons };
  return { action: 'mask', persons: [] };
}

/** 自由記述の置き換えに使ってよい、伏せた名前か（人の名前の形か、6 字以上）。短い語は、地名や普通の語と重なって文を壊すので使わない */
export function isSearchablePerson(name: string): boolean {
  const s = payeeCore(name).replace(/(?:氏|様)$/u, '');
  const n = [...s.replace(/\s/gu, '')].length;
  return (
    n >= 6 ||
    (n >= 3 && new RegExp(`^${PERSON}$`, 'u').test(s)) ||
    /^\p{Lu}[\p{L}'.-]*(?:\s+\p{Lu}[\p{L}'.-]*){1,3}$/u.test(s) ||
    /^[ァ-ヴー]{2,}(?:[・=\s][ァ-ヴー]{2,}){1,3}$/u.test(s)
  );
}
