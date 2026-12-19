#!/usr/bin/env bash
# 過去年度の予算書・決算書（mof-history-v0）の元ファイルを取る。本体は fetch.ts。仕様: docs/guides/mof-history.md
#
# 使い方: bash scripts/datasets/mof-history-v0/fetch.sh <保存先> [使わない]
# - www.bb.mof.go.jp は、GitHub Actions のサーバーには、ある zip にも 404 を返す（2026-12-19）。そのため、ブランチ `inputs/mof-history-v0`
#   （日本から取った元ファイルを、手を加えずに `mof-history-inputs.tar.gz`（中は `zip/`・`xml/`）にまとめて置く）があれば、それを先に保存先に展開する。
#   無いファイルだけサイトから取る。照合は fetch.ts と各 CLI の build（記録と違えば止まる）。
# - REFRESH_INPUTS には対応しない（記録の作り直しは各 CLI の record で、手で行う）。
set -euo pipefail
dest=${1:?usage: fetch.sh <destDir>}
if [ "${REFRESH_INPUTS:-false}" = true ]; then echo "::error::mof-history-v0 は refresh_inputs に対応していない"; exit 1; fi
mkdir -p "$dest"
if git ls-remote --exit-code --heads origin inputs/mof-history-v0 >/dev/null 2>&1; then
  git fetch --quiet --depth=1 origin inputs/mof-history-v0
  git show FETCH_HEAD:mof-history-inputs.tar.gz | tar -xz -C "$dest"
  echo "ブランチ inputs/mof-history-v0 の元ファイルを使う"
fi
node scripts/datasets/mof-history-v0/fetch.ts "$dest"
