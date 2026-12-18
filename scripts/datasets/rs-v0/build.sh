#!/usr/bin/env bash
# RS のデータセット（rs-v0）を、取った CSV から、リリースに置く tar.gz と release.json にまとめる。仕様: docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/rs-v0/build.sh <元ファイルのディレクトリ（<版>/ を持つ）> <作業ディレクトリ> <出力ディレクトリ> <リリースのタグ>
# - 版は datasets/rs-v0/inputs.json の editions（古い順）。中身は package-rs.ts（版ごとに 1-2・2-1・2-2 の 3 ファイルを、手を加えずに入れる）。
# - datasets/rs-v0/manifest.json を書き直す。作業ディレクトリは使わない。
set -euo pipefail

raw=${1:?usage: build.sh <rawDir> <workDir> <outDir> <tag>}
out=${3:?}
tag=${4:?}
editions=$(node -p "Object.keys(require('./datasets/rs-v0/inputs.json').editions).sort().join(',')")
node packages/pipeline/src/migrate/package-rs.ts "$raw" datasets/terms.json "$out" "$tag" "$editions"
cp "$out/manifest.json" datasets/rs-v0/manifest.json
