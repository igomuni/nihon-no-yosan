# データセットの作り方（GitHub Actions の dataset-release 用）

`.github/workflows/dataset-release.yml` が、ここの `<データセット>/` の 2 つのスクリプトを呼ぶ。手順と注意は `docs/guides/web-publish.md` の「Actions でデータセットを作る」。

| データセット | 元ファイル | 作り方 |
|---|---|---|
| `gyoukaku-v0` | www.gyoukaku.go.jp の Excel 10 個（`datasets/gyoukaku-v0/inputs.json`） | 変換・名前を伏せる処理・manifest・確認の数・`package-gyoukaku.ts`（`docs/guides/gyoukaku.md`） |
| `rs-v0` | rssystem.go.jp の ZIP（`datasets/rs-v0/inputs.json`。使うのは版ごとに 1-2・2-1・2-2 の 3 本）。Actions からは取れないので、ブランチ `inputs/rs-v0` に置く（下） | `package-rs.ts`（1-2・2-1・2-2 を手を加えずに） |
| `mof-history-v0` | www.bb.mof.go.jp の CSV の zip 66 本（`inputs.json`）と、予算書【XML版】の目次と XML 7,599 件（`jikou-inputs.json`・`jikou-hosei-inputs.json`。約 190 MB、取るのに約 8 分）。Actions からは取れないので、ブランチ `inputs/mof-history-v0` に置く（下） | `mof-archive-cli.ts`・`mof-jikou-cli.ts`・`mof-jikou-hosei-cli.ts`（突き合わせに基準データ `reference-v0` をリリースから取る）・`package-history.ts`（`docs/guides/mof-history.md`） |
| `rs-spend-v0` | rssystem.go.jp の ZIP の 5-1〜5-4（`datasets/rs-v0/inputs.json`）。伏せる前の氏名を含むので、ブランチにも置かない。作業環境で名前を伏せたあとの tar.gz を、ブランチ `inputs/rs-spend-v0` に置く（下） | 作業環境で `package-rs-spend.ts`、Actions で `release-rs-spend.ts`（伏せ残しの照合）（`docs/guides/rs-spend.md`） |

## 決まり（データセットを足すとき）

- `fetch.sh <保存先> [元ファイルを置いたリリースのタグ]`: 元ファイルを取り、`datasets/<名前>/inputs.json` と SHA-256・バイト数を照合する。違えば止まる。環境変数 `REFRESH_INPUTS=true` のときは、照合せずに取り、`inputs.json` を書き直す。2 番目の引数は、サイトに届かないときのための、元ファイルを置いたリリース（`dataset-<名前>-inputs`。あるときだけ渡る）。
- `build.sh <元ファイル> <作業ディレクトリ> <出力ディレクトリ> <タグ>`: `<出力ディレクトリ>` に、リリースに置く tar.gz、`release.json`（`tag`・`asset`・`sha256`・`bytes`・`manifestSha256`・`files`）、`manifest.json` を作り、`datasets/<名前>/manifest.json` を書き直す。確認の数があれば `<出力ディレクトリ>/checks/` に置く（run の Artifacts に残る。元のセルの文字をそのまま持つものは置かない）。
- `release-notes.md`: リリースの説明（出典・利用条件）。
- tar.gz は、展開すると `datasets/<名前>/manifest.json` と全件一致すること（ワークフローが `verify.ts` で確かめる）。manifest は、同じ元ファイルからは同じバイト列になること（変わらなければリリースしない、の判定に使う）。
- `datasets/terms.json` で、元のサイトの利用条件が公開してよい状態でなければ止まること（各 `package-*.ts` が確かめる）。
- 足したら、ワークフローの `dataset` の `options` に名前を足す。

## RS の ZIP のブランチ（`inputs/rs-v0`）

rssystem.go.jp は、GitHub Actions のサーバーには、ZIP の URL にもサイトのページ（HTML、200）を返す（2026-12-19。日本からは同じ URL で ZIP が取れる）。そのため、日本から取った ZIP を、手を加えずに、ブランチ `inputs/rs-v0`（main と履歴を共有しない）に `<版>/<ZIP の名前>` で置く。`fetch.sh` は、そのブランチの ZIP を `inputs.json` と照合して使う。

- 置く ZIP は、版ごとに 1-2・2-1・2-2 の 3 本（2026-12-19 に 2025・2026 年度版の 6 本、計 13 MB）。
- サイトが出し直したら: 日本から取った新しい ZIP をブランチにコミットして push し、ワークフローを `refresh_inputs` を入れて動かす（`inputs.json` の 3 本ずつの記録が書き直され、PR に入る。ほかの 12 本の記録は古いまま）。版を足すときは、`inputs.json` の `editions` に版を足す変更を先に入れる。
- 取り方: `python3 -I scripts/datasets/rs-v0/fetch.py datasets/rs-v0/inputs.json <保存先> --only 1-2,2-1,2-2`（`<保存先>/_zips/<版>/` に ZIP が残る）。

## 予算書・決算書の元ファイルのブランチ（`inputs/mof-history-v0`）

www.bb.mof.go.jp も、GitHub Actions のサーバーには、ある zip に 404 を返す（2026-12-19。日本からは取れる）。そのため、日本から `fetch.ts` で取った元ファイル（`zip/`・`xml/`）を、手を加えずに `mof-history-inputs.tar.gz`（2026-12-19 に 23 MB）にまとめて、ブランチ `inputs/mof-history-v0` に置く。`fetch.sh` が保存先に展開し、`fetch.ts` と各 CLI の build が記録と照合する。元ファイルを足したら（年度を足すなど）、記録（`record`）を main に入れ、tar.gz を作り直してブランチにコミットする。

## RS の支出先のブランチ（`inputs/rs-spend-v0`）

RS の支出先の表（5-1〜5-4）には、伏せる前の氏名が入っている。このリポジトリは公開なので、ZIP も CSV も、ブランチ・リリース・run の Artifacts のどれにも置かない。日本から ZIP を取れる作業環境で名前を伏せ、できた `rs-spend-v0.tar.gz` だけを、ブランチ `inputs/rs-spend-v0`（main と履歴を共有しない）の直下に置く。Actions は、それを次のとおり確かめてからリリースする。

- 元にした CSV の SHA-256 が、`datasets/rs-v0/inputs.json` の記録と同じ。
- 今の規則（`redactSpend` と、`datasets/payee-names/` の 3 つの一覧）をもう一度かけても、1 バイトも変わらない。規則や一覧を直して、伏せる名前が増えたのに作り直していなければ、ここで止まる。伏せる名前が減っただけのときは止まらないので、規則を直したら必ず作り直す。

置き直すのは、サイトが CSV を出し直したときと、規則か一覧を直したとき。手順（作業環境。リポジトリの直下で）:

1. `python3 -I scripts/datasets/rs-v0/fetch.py datasets/rs-v0/inputs.json <保存先> --only 5-1,5-2,5-3,5-4`
2. `node packages/pipeline/src/migrate/package-rs-spend.ts <保存先> datasets/terms.json <出力ディレクトリ>`
3. `<出力ディレクトリ>/rs-spend-v0.tar.gz` だけをブランチにコミットして push する（`<保存先>` と `kept-names-without-corp-number.txt` は置かない）。**push した時点で、中身は誰でも見られる。**

## これから足すもの（予定）

基準データ（`reference-v0`）など、ほかの予算系のデータも、同じ決まりで足せる。今は手作業でリリースしている（`docs/guides/web-publish.md`）。
