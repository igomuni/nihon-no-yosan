#!/usr/bin/env bash
# RS の支出先のデータセット（rs-spend-v0）の、名前を伏せたあとの tar.gz を、ブランチ inputs/rs-spend-v0 から取る。仕様: docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/rs-spend-v0/fetch.sh <保存先のディレクトリ> [使わない]
# - RS の配布物（ZIP）の支出先の表は、伏せる前の氏名を含む。リポジトリは公開なので、ZIP はブランチにも置かない（rs-v0 と違うところ）。
#   作業環境で package-rs-spend.ts を動かして作った rs-spend-v0.tar.gz だけを置く。置き方は scripts/datasets/README.md。
# - 環境変数 REFRESH_INPUTS は使わない（元ファイルが出し直されたら、作業環境で作り直して、ブランチに置き直す）。
set -euo pipefail

dest=${1:?usage: fetch.sh <destDir>}
if [ "${REFRESH_INPUTS:-false}" = true ]; then echo "::error::rs-spend-v0 では refresh_inputs は使えない（作業環境で作り直して、ブランチ inputs/rs-spend-v0 に置き直す）"; exit 1; fi
if ! git ls-remote --exit-code --heads origin inputs/rs-spend-v0 >/dev/null 2>&1; then
  echo "::error::ブランチ inputs/rs-spend-v0 が無い（名前を伏せたあとの rs-spend-v0.tar.gz を置く。scripts/datasets/README.md）"
  exit 1
fi
mkdir -p "$dest"
git fetch --quiet --depth=1 origin inputs/rs-spend-v0
git archive FETCH_HEAD rs-spend-v0.tar.gz | tar -x -C "$dest"
ls -l "$dest/rs-spend-v0.tar.gz"
