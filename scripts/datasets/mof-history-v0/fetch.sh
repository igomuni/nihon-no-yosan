#!/usr/bin/env bash
# 過去年度の予算書・決算書（mof-history-v0）の元ファイルを取る。本体は fetch.ts。仕様: docs/guides/mof-history.md
#
# 使い方: bash scripts/datasets/mof-history-v0/fetch.sh <保存先> [元ファイルを置いたリリースのタグ（使わない）]
# - REFRESH_INPUTS には対応しない（記録と違えば止まる。記録の作り直しは各 CLI の record で、手で行う）。
set -euo pipefail
dest=${1:?usage: fetch.sh <destDir>}
if [ "${REFRESH_INPUTS:-false}" = true ]; then echo "::error::mof-history-v0 は refresh_inputs に対応していない"; exit 1; fi
node scripts/datasets/mof-history-v0/fetch.ts "$dest"
