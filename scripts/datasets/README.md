# データセットの作り方（GitHub Actions の dataset-release 用）

`.github/workflows/dataset-release.yml` が、ここの `<データセット>/` の 2 つのスクリプトを呼ぶ。手順と注意は `docs/guides/web-publish.md` の「Actions でデータセットを作る」。

| データセット | 元ファイル | 作り方 |
|---|---|---|
| `gyoukaku-v0` | www.gyoukaku.go.jp の Excel 10 個（`datasets/gyoukaku-v0/inputs.json`） | 変換・名前を伏せる処理・manifest・確認の数・`package-gyoukaku.ts`（`docs/guides/gyoukaku.md`） |
| `rs-v0` | rssystem.go.jp の ZIP（版ごとに 15 本、`datasets/rs-v0/inputs.json`） | `package-rs.ts`（1-2・2-1・2-2 を手を加えずに） |

## 決まり（データセットを足すとき）

- `fetch.sh <保存先> [元ファイルを置いたリリースのタグ]`: 元ファイルを取り、`datasets/<名前>/inputs.json` と SHA-256・バイト数を照合する。違えば止まる。環境変数 `REFRESH_INPUTS=true` のときは、照合せずに取り、`inputs.json` を書き直す。2 番目の引数は、サイトに届かないときのための、元ファイルを置いたリリース（`dataset-<名前>-inputs`。あるときだけ渡る）。
- `build.sh <元ファイル> <作業ディレクトリ> <出力ディレクトリ> <タグ>`: `<出力ディレクトリ>` に、リリースに置く tar.gz、`release.json`（`tag`・`asset`・`sha256`・`bytes`・`manifestSha256`・`files`）、`manifest.json` を作り、`datasets/<名前>/manifest.json` を書き直す。確認の数があれば `<出力ディレクトリ>/checks/` に置く（run の Artifacts に残る。元のセルの文字をそのまま持つものは置かない）。
- `release-notes.md`: リリースの説明（出典・利用条件）。
- tar.gz は、展開すると `datasets/<名前>/manifest.json` と全件一致すること（ワークフローが `verify.ts` で確かめる）。manifest は、同じ元ファイルからは同じバイト列になること（変わらなければリリースしない、の判定に使う）。
- `datasets/terms.json` で、元のサイトの利用条件が公開してよい状態でなければ止まること（各 `package-*.ts` が確かめる）。
- 足したら、ワークフローの `dataset` の `options` に名前を足す。

## これから足すもの（予定）

予算書・決算書などの予算系のデータ（`reference-v0`・`mof-history-v0` など）も、同じ決まりで足せる。今は手作業でリリースしている（`docs/guides/web-publish.md`）。
