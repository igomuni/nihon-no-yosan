#!/usr/bin/env bash
# RS のデータセット（rs-v0）の元ファイル（サイトの ZIP を展開した CSV）を取る。仕様: docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/rs-v0/fetch.sh <保存先のディレクトリ> [ZIP を置いたリリースのタグ]
# - 本体は fetch.py（ZIP の中の名前が CP932 なので Python の zipfile で展開する）。inputs.json と照合する。
# - 2 番目の引数のリリースがあれば、その ZIP（<版>_<ZIP の名前>）を先に使う（サイトに届かないとき用）。
# - 環境変数 REFRESH_INPUTS=true のときは、照合せずに取り、inputs.json の SHA-256・バイト数を書き直す（サイトが出し直したとき）。
set -euo pipefail

dest=${1:?usage: fetch.sh <destDir> [fallbackReleaseTag]}
fallback=${2:-}
args=(datasets/rs-v0/inputs.json "$dest")
if [ -n "$fallback" ]; then
  zips="$dest/_fallback"
  mkdir -p "$zips"
  gh release download "$fallback" --dir "$zips/all" --clobber
  # リリースの asset の名前は <版>_<ZIP の名前>（リリースには同じ名前のファイルを 2 つ置けないため）
  for f in "$zips/all"/*.zip; do
    b=$(basename "$f"); ed=${b%%_*}; mkdir -p "$zips/$ed"; mv "$f" "$zips/$ed/${b#*_}"
  done
  args+=(--zip-dir "$zips")
fi
if [ "${REFRESH_INPUTS:-false}" = true ]; then args+=(--refresh); fi
python3 -I scripts/datasets/rs-v0/fetch.py "${args[@]}"
rm -rf "$dest/_fallback"
