#!/usr/bin/env bash
# RS のデータセット（rs-v0）の元ファイル（サイトの ZIP を展開した CSV）を取る。仕様: docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/rs-v0/fetch.sh <保存先のディレクトリ> [使わない]
# - 本体は fetch.py（ZIP の中の名前が CP932 なので Python の zipfile で展開する）。inputs.json と照合する。取るのは、データセットに入れる 1-2・2-1・2-2 だけ。
# - rssystem.go.jp は、GitHub Actions のサーバーには ZIP でなくサイトのページ（HTML）を返す（2026-12-19）。そのため、ブランチ `inputs/rs-v0`
#   （`<版>/<ZIP の名前>` を置く。日本から取った ZIP を、手を加えずに置く）があれば、その ZIP を使い、無いものだけサイトから取る。置き方は scripts/datasets/README.md。
# - 環境変数 REFRESH_INPUTS=true のときは、照合せずに取り、inputs.json の SHA-256・バイト数を書き直す（サイトが出し直したとき）。
set -euo pipefail

dest=${1:?usage: fetch.sh <destDir>}
args=(datasets/rs-v0/inputs.json "$dest" --only 1-2,2-1,2-2)
if git ls-remote --exit-code --heads origin inputs/rs-v0 >/dev/null 2>&1; then
  mkdir -p "$dest/_branch"
  git fetch --quiet --depth=1 origin inputs/rs-v0
  git archive FETCH_HEAD | tar -x -C "$dest/_branch"
  echo "ブランチ inputs/rs-v0 の ZIP を使う"
  args+=(--zip-dir "$dest/_branch")
fi
if [ "${REFRESH_INPUTS:-false}" = true ]; then args+=(--refresh); fi
python3 -I scripts/datasets/rs-v0/fetch.py "${args[@]}"
rm -rf "$dest/_branch" "$dest/_zips"
