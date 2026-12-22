# 画面の公開（GitHub Pages）と基準データの配り方

画面（`apps/web`）は静的サイトで、GitHub Pages に公開する。画面が読む JSON は git に入れず、GitHub Releases の基準データ（公開分）から CI で作る。土台の理由は `docs/decisions/0006-web-app.md`。

公開先: https://igomuni.github.io/nihon-no-yosan/

## 流れ

```text
Releases (dataset-reference-v0-r2)       リポジトリ                       CI（.github/workflows/pages.yml）
  reference-v0.tar.gz  ──ダウンロード──▶  datasets/reference-v0/             ① SHA-256 を release.json と照合
  （公開分の基準データ）                    release.json                      ② 展開して published-manifest.json と全ファイル照合
                                           published-manifest.json          ③ npm run build:data（JSON と about.json）
                                           datasets/terms.json              ④ npm run build（vite）
                                                                            ⑤ GitHub Pages に配る
```

`main` に入るたびに動く（手動でも動かせる）。過去年度のデータも、同じ流れで、もう 1 つの tar.gz（`dataset-mof-history-v0`）から取り込む（下の「過去年度のデータ」）。基準データを更新したときは、新しい tar.gz を同じ手順で作り直し、`release.json`・`published-manifest.json` を更新する。

## 過去年度のデータ（FY2014〜FY2024 と、補正の事項 FY2025・FY2026）

基準データ（FY2023 以降）とは別のデータセット `mof-history-v0`（`docs/guides/mof-history.md`）を、同じやり方で配る。財務省の予算書・決算書データベースの公式 CSV・XML から作った CSV だけ（PDF・原本は入れない）。

```bash
node packages/pipeline/src/migrate/package-history.ts data/dataset/mof-history-v0 datasets/mof-history-v0/manifest.json datasets/terms.json <出力ディレクトリ>
gh release create dataset-mof-history-v0 <出力ディレクトリ>/mof-history-v0.tar.gz --title ... --notes-file ...
cp <出力ディレクトリ>/release.json datasets/mof-history-v0/release.json
```

- **入れるもの:** `datasets/mof-history-v0/manifest.json` の全ファイル（190 件）と `manifest.json`。計 191 ファイル、6.6 MB（tar.gz。`dataset-mof-history-v0-r3`、FY2014〜FY2016 を足した版）。中身を足して出し直すときは、タグを変える（例: `dataset-mof-history-v0-r3`。`package-history.ts` の最後の引数）。同じタグの tar.gz を差し替えると、`main` の CI が SHA-256 の不一致で失敗する。現在のタグは `datasets/mof-history-v0/release.json`。
- **公開してよい条件:** `terms.json` で `bb.mof.go.jp` が `pdl1.0`・`page-read`（利用条件の本文を読んだ）。違えば `package-history.ts` が止まる。tar は、macOS の bsdtar でも Linux の GNU tar でも作れる（所有者を 0 にする指定を、tar の種類で選ぶ）。
- **照合:** 作る前に、ディレクトリが manifest と全件一致することを確かめる。CI は、tar.gz の SHA-256 を `release.json` と照合し、展開して `verify.ts` で manifest と全件照合してから、`npm run build:data` に渡す（`build:data` は、過去年度のディレクトリがあるときだけ、過去年度を足す）。
- **順序:** Releases に tar.gz を置いてから、`release.json` をコミットした変更を `main` に入れる（置く前に入れると、`main` に入るたびに動く CI がダウンロードに失敗する）。
- 画面の出典の 1 行と「出典と利用条件」のページは、財務省の予算書・決算書データベース（PDL1.0）の表記のまま（過去年度で変わらない）。

## RS のデータ（`rs-v0`）

画面の「RS」タブ（`rs-tab.md`）のデータは、行政事業レビュー見える化サイトの CSV から作る。基準データ・過去年度とは別の、3 つ目のデータセットとして、GitHub Releases（タグ `dataset-rs-v0`）に置く。

- **入れるもの:** 版（2025 年度版・2026 年度版）ごとに、画面のデータ作りに使う 3 ファイル（`1-2` 事業概要等、`2-1` 予算・執行サマリ、`2-2` 予算種別・歳出予算項目）を、**手を加えずに**（サイトの配布物の ZIP を展開した CSV。`datasets/rs-v0/inputs.json` に、ZIP と CSV の SHA-256 を記録）、と `manifest.json`。tar.gz の中は `2025/`・`2026/`。見出しの NFKC とセルの前後の空白の除去は、読む側（`readRsCsv`）が行う。計 7 ファイル、13 MB（tar.gz）。ほかの 12 ファイル（支出先・効果発現経路など）は入れない。
- **作り方:** `node packages/pipeline/src/migrate/package-rs.ts data/download/rs datasets/terms.json <出力ディレクトリ> <タグ> [版（既定 2025,2026）]`（第 1 引数は、`2025/`・`2026/` を持つ親のディレクトリ）。`terms.json` で `rssystem.go.jp` が、本文を読んだ（`page-read`）PDL1.0 でなければ止まる。出力は `manifest.json`・`rs-v0.tar.gz`・`release.json`。`gh release create <タグ> <出力ディレクトリ>/rs-v0.tar.gz ...` で置き、`manifest.json` と `release.json` を `datasets/rs-v0/` に置く。tar.gz の SHA-256 は、リリースに置いたものを正とする。現行の Release は `dataset-rs-v0-r3`（2026-12-02）。
- **GitHub Actions で作る（ふつうはこちら）:** 下の「Actions でデータセットを作る」（`dataset` に `rs-v0`）。サイトの ZIP を取り直して `inputs.json` と照合し（サイトが出し直していたら止まる。`refresh_inputs` で `inputs.json` を書き直して進める）、`package-rs.ts` で作る。2026-12-19 に、手元（クラウドの作業環境）で同じ手順を通し、`manifest.json` が `dataset-rs-v0-r3` のものとバイト列まで一致した。
- **CI:** `pages.yml` が、タグから tar.gz をダウンロードし、SHA-256 を `release.json` と照合し、`data/download/rs/` に展開して、`verify.ts` で manifest と全件照合してから、`npm run build:data`（RS のディレクトリがあれば `rs/jigyo.json.gz` を作り、`about.json` に `rs` を出す）に渡す。展開した 3 ファイルから作ったデータは、手元の CSV から作ったものと同じだった（`rs/jigyo.json.gz` の SHA-256 が一致。2026-10-28）。 2026-12-02 に、展開した tar.gz から作った `rs/jigyo.json.gz` が、手元の CSV から作ったものとバイト列まで一致することを確かめた（r3）。
- **中身を足して出し直すときは、タグを変える**（過去年度と同じ。同じタグの差し替えは、`main` の CI が SHA-256 の不一致で失敗する）。**順序:** Releases に置いてから、`release.json` をコミットした変更を `main` に入れる。
- **出典:** 出典は「行政事業レビュー見える化サイト（https://rssystem.go.jp）」。RS のタブの出典の表示と、「出典と利用条件」の RS の節は、`about.json` の `rs` から出す。

## RS の支出先のデータ（`rs-spend-v0`）

RS の支出先の CSV（5-1〜5-4）を、個人名の可能性がある名前を伏せて配る、4 つ目のデータセット。規則と限界は `rs-spend.md`。画面は読まない（`build:data` と CI は使わない）。

- **作り方:** `node packages/pipeline/src/migrate/package-rs-spend.ts data/download/rs datasets/terms.json <出力ディレクトリ> <タグ> [版（既定 2025,2026）]`（第 1 引数は、`2025/`・`2026/` を持つ親のディレクトリ。約 20 秒）。`terms.json` で `rssystem.go.jp` と `houjin-bangou.nta.go.jp` が、どちらも本文を読んだ（`page-read`）PDL1.0 でなければ止まる。出力は `manifest.json`・`rs-spend-v0.tar.gz`・`release.json`・`kept-names-without-corp-number.txt`（確認用。tar.gz には入れない）。
- **置くもの:** 版（2025 年度版・2026 年度版）ごとに 4 ファイルと `manifest.json`（計 9 ファイル、15.7 MB（tar.gz）。tar.gz の中は `2025/`・`2026/`）。サイトの配布物から、見出しとセルの NFKC・前後の空白の除去と、伏せ字をして作る（元号は変えない。伏せる名前は版ごとに別々に決める）。`manifest.json` は `datasets/rs-spend-v0/manifest.json` に置く。
- **公開:** Releases に置いた。タグの履歴: `dataset-rs-spend-v0`・`-r2`・`-r3`（2026-12-02。この 3 つは、伏せ残しがあったので 2026-12-22 にリリースを消した。タグは残る）→ `-r4`（2026-12-22。伏せ字を、個人の氏名だけにした）→ `-r5`（2026-12-22。規則で見つからない氏名 13 セルを伏せた）。`release.json` は `datasets/rs-spend-v0/`。tar.gz の SHA-256 は、リリースに置いたものを正とする。中身を出し直すときは、タグを変える。
- **GitHub Actions で作る（ふつうはこちら）:** 下の「Actions でデータセットを作る」（`dataset` に `rs-spend-v0`）。名前を伏せるところまでは作業環境で行い、Actions は、伏せたあとの tar.gz を確かめてリリースする（`scripts/datasets/README.md` の「RS の支出先のブランチ」）。

## 昔の行政事業レビューのデータ（`gyoukaku-v0`）

行革事務局の「主要事項のデータベース」（2014〜2023 年度版）の事業シートを、RS の CSV の形にしたデータセット。作り方・限界は `gyoukaku.md`。`build:data` は、ディレクトリ（`data/dataset/gyoukaku-v0`）があれば、1-2・2-1 から RS のタブに 2014〜2020 年度を足す（`rs-tab.md` の「昔の年度」）。

- **入れるもの:** `datasets/gyoukaku-v0/manifest.json` の全ファイル（年度ごとに 1-2・2-1・2-2・5-1・5-3・5-4 の 6 表、名前を伏せたあと）と `manifest.json`。計 61 ファイル、64.3 MB（tar.gz。展開すると 約 429 MB）。tar.gz の中は `2014/`〜`2023/`。変換の出力にある `anomalies.csv`（元のセルの文字をそのまま持つ）と `kept-names-without-corp-number.txt`（確認用）は入れない。
- **作り方:** `node packages/pipeline/src/migrate/package-gyoukaku.ts <変換の出力ディレクトリ> datasets/gyoukaku-v0/manifest.json datasets/terms.json <出力ディレクトリ> [タグ（既定 dataset-gyoukaku-v0）]`。manifest の全ファイルの SHA-256・バイト数が一致しなければ止まる。`terms.json` で `gyoukaku.go.jp` が、本文を読んだ（`page-read`）PDL1.0 でなければ止まる。出力は `gyoukaku-v0.tar.gz`・`release.json`。`gh release create <タグ> <出力ディレクトリ>/gyoukaku-v0.tar.gz ... --latest=false` で置き、`release.json` を `datasets/gyoukaku-v0/` に置く。tar.gz の SHA-256 は、リリースに置いたものを正とする。
- **照合:** 作った tar.gz を展開し、`verify.ts` で manifest と全件一致することを確かめた（2026-12-19）。
- **GitHub Actions で作る（ふつうはこちら）:** 下の「Actions でデータセットを作る」（`dataset` に `gyoukaku-v0`）。
- **CI:** `pages.yml` が、タグから tar.gz をダウンロードし、SHA-256 を `release.json` と照合し、`data/dataset/gyoukaku-v0/` に展開して、`verify.ts` で manifest と全件照合してから、`npm run build:data` に渡す。
- **タグの履歴:** `dataset-gyoukaku-v0`（2026-12-19）→ `dataset-gyoukaku-v0-r2`（2026-12-19。1-2 に前の版の番号の 2 列を足した。ほかの表は変わらない） → `dataset-gyoukaku-v0-r3`（2026-12-19。2014 年度版の、金額の欄に別の単位で書いたとみられる 21 か所を、補正一覧 `datasets/gyoukaku-v0/corrections.csv` で直した。全版の 2-1 に `旧DB:補正` の列を足した。1-2・2-2・支出先の表は変わらない）→ `dataset-gyoukaku-v0-r4`（2026-12-22。支出先の伏せ字を、個人の氏名だけにした）→ `dataset-gyoukaku-v0-r5`（2026-12-22。規則で見つからない氏名 71 セルを伏せた。ほかは変わらない）。最初の 3 つのリリースは、伏せ残しがあったので 2026-12-22 に消した（タグは残る）。
- **中身を出し直すときは、タグを変える**。**順序:** Releases に置いてから、`release.json` をコミットした変更を `main` に入れる（置く前に入れると、`main` に入るたびに動く CI がダウンロードに失敗する）。
- **出典:** 「出典：行政改革・効率化推進事務局ホームページ（https://www.gyoukaku.go.jp/index.html）の「行政事業レビューシートの主要事項のデータベース」を加工して作成」。利用条件は `https://www.gyoukaku.go.jp/riyoukiyaku/riyoukiyaku.html`（PDL1.0 に準拠）。

## 調達ポータルの落札実績のデータ（`p-portal-v0`）

画面「調達を観る」（`procurement.md`）のデータは、調達ポータルの落札実績オープンデータ（全件データ）から作る、5 つ目のデータセット（タグ `dataset-p-portal-v0`）。

- **入れるもの:** 取り込んだ zip を展開した CSV（年度ごと 14 個。手を加えない）と `manifest.json`。計 15 ファイル、16.4 MB（tar.gz。展開すると 約 55 MB）。zip そのものと、仕様書の PDF は入れない。
- **作り方:** `node packages/pipeline/src/migrate/package-procurement.ts <取り込みのディレクトリ> datasets/terms.json <出力ディレクトリ>`。`terms.json` で `p-portal.go.jp` が、本文を読んだ（`page-read`）`gov-terms-2.0` でなければ止まる。出力は `manifest.json`・`p-portal-v0.tar.gz`・`release.json`。`gh release create dataset-p-portal-v0 <出力ディレクトリ>/p-portal-v0.tar.gz ...` で置き、`manifest.json` と `release.json` を `datasets/p-portal-v0/` に置く。tar.gz の SHA-256 は、リリースに置いたものを正とする（置いたものを取り直して、`release.json` と一致することを確かめた）。
- **CI:** `pages.yml` が、タグから tar.gz をダウンロードし、SHA-256 を `release.json` と照合し、`data/dataset/p-portal-v0/` に展開して、`verify.ts` で manifest と全件照合してから、`npm run build:data`（ディレクトリがあれば `procurement/*.json.gz` を作り、`about.json` に `procurement` を出す）に渡す。 2026-12-02 に、展開した tar.gz から作った `rs/jigyo.json.gz` が、手元の CSV から作ったものとバイト列まで一致することを確かめた（r3）。
- **中身を足して出し直すときは、タグを変える**（同じタグの差し替えは、`main` の CI が SHA-256 の不一致で失敗する）。**順序:** Releases に置いてから、`release.json` をコミットした変更を `main` に入れる。
- **出典:** 「出典：調達ポータル（https://www.p-portal.go.jp/）」。画面の下の出典の表示と、「出典と利用条件」の調達ポータルの節は、`about.json` の `procurement` から出す。

## Actions でデータセットを作る（`dataset-release`）

`.github/workflows/dataset-release.yml`。Actions のタブから手で動かす（Run workflow）。今は `gyoukaku-v0`・`rs-v0`・`mof-history-v0`・`rs-spend-v0`。データセットごとの作り方は `scripts/datasets/<名前>/`（決まりは `scripts/datasets/README.md`）。

1. **元ファイルを取る**（`fetch.sh`）: サイトからブラウザの User-Agent で取り、`datasets/<名前>/inputs.json` と SHA-256・バイト数を照合する。違えば止まる（`refresh_inputs` を入れると、`inputs.json` を書き直して進める）。サイトに届かないときは、リリース `dataset-<名前>-inputs` があれば、そこから取る（`gyoukaku-v0`）。`rs-v0` は、サイトが Actions のサーバーに ZIP を返さないので、ブランチ `inputs/rs-v0` の ZIP を使う。`mof-history-v0` も、サイトが Actions のサーバーに 404 を返すので、ブランチ `inputs/mof-history-v0` の元ファイルを使う（どちらも `scripts/datasets/README.md`）。`rs-spend-v0` は、伏せる前の氏名を公開の場所に置かないよう、作業環境で名前を伏せたあとの tar.gz をブランチ `inputs/rs-spend-v0` から取り、伏せ残しが無いか確かめる。
2. **作る**（`build.sh`）: tar.gz・`release.json`・`manifest.json`。`datasets/<名前>/manifest.json` を書き直す。
3. **照合**: tar.gz を展開して、`verify.ts` で manifest と全件照合する。
4. **変わったか**: 作り直した manifest の SHA-256 が、今の `release.json` の `manifestSha256` と同じなら、ここで終わる（リリースも PR も作らない。`force` で作る）。
5. **リリース**: `gh release create <タグ> ... --latest=false`。タグを空にすると、今のタグの次の `-rN`。同じタグがあれば止まる。置いたものを取り直して、SHA-256 を照合する。
6. **更新を出す**: `main` で動かしたときは、`datasets/<名前>/` の変更（`manifest.json`・`release.json`、書き直したときは `inputs.json`）を、draft PR（ブランチ `data/<タグ>`）にする。作業ブランチで動かしたときは、そのブランチに積む（変換の直しと同じ PR に入る）。マージは人が行う。マージすると `pages.yml` が新しいリリースで画面を作り直す。

- run の Artifacts に、`manifest.json`・`release.json`・確認の数（`gyoukaku-v0` の `checks/`）を残す。`anomalies.csv`（元のセルの文字をそのまま持つ）は残さない。
- リポジトリの設定: PR を出すには、Settings → Actions → General → Workflow permissions の「Allow GitHub Actions to create and approve pull requests」を入れる。切れていると、ブランチだけ push して、PR を作る URL を run の Summary に書く。Actions（`GITHUB_TOKEN`）が作った PR と push では、`ci` のワークフローは動かない（GitHub の仕様）。
- 手元で同じことをするときは、`bash scripts/datasets/<名前>/fetch.sh <保存先>` と `bash scripts/datasets/<名前>/build.sh <元ファイル> <作業> <出力> <タグ>`（リポジトリの直下で）。2026-12-19 に、クラウドの作業環境で両方を通し、`gyoukaku-v0` は `dataset-gyoukaku-v0-r3`、`rs-v0` は `dataset-rs-v0-r3` の `manifest.json` と、それぞれバイト列まで一致した（元ファイルもサイトから取り直し、`inputs.json` と一致）。GitHub Actions から: www.gyoukaku.go.jp は届いた（2026-12-19、`gyoukaku-v0` が最後まで通った）。rssystem.go.jp は ZIP を返さず、www.bb.mof.go.jp は 404 を返す（上）。
- `mof-history-v0` も 2026-12-19 に足した。クラウドの作業環境で、元ファイル（zip 66 本・XML 7,599 件）をサイトから取り直して作り、`manifest.json` が `dataset-mof-history-v0-r3` のものとバイト列まで一致した。
- 基準データ（`reference-v0`）は、まだ手作業（このページの上の節）。同じ決まりで `scripts/datasets/` に足せる。

## AI・プログラムから使うための入口

`data/index.json`（データの目録）、`llms.txt`、`index.html` の説明は、`ai-access.md`。

## 基準データの公開分

`packages/pipeline/src/migrate/package.ts` が、基準データ（`data/dataset/reference-v0/`、手元の全体）から、公開できる分だけの `reference-v0.tar.gz` を作る。

```bash
node packages/pipeline/src/migrate/package.ts data/dataset/reference-v0 datasets/reference-v0/manifest.json <出力ディレクトリ> dataset-reference-v0-r2
gh release create dataset-reference-v0-r2 <出力ディレクトリ>/reference-v0.tar.gz --title ... --notes-file ... --latest=false
cp <出力ディレクトリ>/manifest.json datasets/reference-v0/published-manifest.json
cp <出力ディレクトリ>/release.json datasets/reference-v0/release.json
```

- **入れる書:** `datasets/terms.json` で、利用条件の本文を読んだ（`basis` = `page-read`）書で、`status` が `unconfirmed` でないもの。今は 675 書（`pdl1.0` 655、`diet-courts` 20）。
- **入れない書:** 会計検査院と裁判官訴追委員会の 10 書（規約のサイトが応答せず、本文が未読）。CSV と plain text を入れず、`unresolved.csv` からその書の行を除く。`pdf-corpus-freeze.json` と `plain-text-manifest.json` は全 PDF の記録（URL・SHA-256）のままで、その 10 書の内容は含まない。manifest の `published.excludedSources` に、入れなかった書を残す。
- **タグの履歴:** `dataset-reference-v0`（671 書、2026-10-23）→ `dataset-reference-v0-r2`（675 書、2026-11-11。厚生労働省の FY2027 の 4 書を追補した。既存の書のファイルは変わらない。追加 20 ファイル、変更 3 ファイル）。中身を足して出し直すときは、タグを変える（同じタグの差し替えは、`main` の CI が SHA-256 の不一致で失敗する）。**順序:** Releases に置いてから、`release.json` と `published-manifest.json` をコミットした変更を `main` に入れる（置く前に入れると、`main` の CI が、ダウンロードに失敗する）。
- **PDF は入れない。** CSV と plain text、予算書の CSV だけ（43.0 MB、2,268 ファイル）。
- **照合:** tar.gz の中身は `verify.ts` で公開分の manifest と全件一致する。tar.gz 自体の SHA-256 は `release.json` に固定する（tar の並びは決まっているが、tar.gz のバイト列は作るたびに変わりうるので、リリースに置いたものを正とする）。
- 出力は公開分の基準データだけで作るので、手元の全体から作る JSON より、会計検査院・裁判官訴追委員会の項が少ない（FY2023〜FY2027 の年度推移で 1,242 → 1,239 行、概算要求書の URL 478 → 468）。

## 出典と利用条件の表示

PDL1.0 は、出典の記載と、加工したことの記載を求め、加工した情報を国が作成した未加工の情報のように見せることを禁じる。画面は次を出す。

- 全画面の下に、出典と加工の 1 行（`apps/web/src/components/SourceNote.tsx`）。
- 「出典と利用条件」のページ（`#/about`、`apps/web/src/AboutPage.tsx`）: 出典と加工の説明、誤りの可能性、機関ごとの規約へのリンク（`about.json`。`build:data` が、取り込んだ書の機関と `terms.json` から作る）、国会・裁判所の資料の扱い、取り込んだ資料の数、入れていない機関。
- `build:data` は、`terms.json` で `pdl1.0` か `diet-courts` でない機関の書が基準データに含まれていたら止まる（公開してはいけないものを黙って通さない）。

## 未確認

- 会計検査院と裁判官訴追委員会の規約の本文（サイトが応答しない）。読めたら、その 10 書を入れて公開分を作り直す。
- 規約は変わることがある。基準データを更新するときに、規約のページを読み直す。
- 国会・裁判所の資料を画面に載せる範囲（名前・コード・金額・頁の表）は、法律の専門家には確かめていない（`docs/decisions/0004`、`0005`）。
