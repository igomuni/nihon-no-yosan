#!/usr/bin/env bash
# RS の支出先のデータセット（rs-spend-v0）を、名前を伏せたあとの tar.gz から確かめて、リリースに置く形にする。仕様: docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/rs-spend-v0/build.sh <fetch.sh の保存先> <作業ディレクトリ> <出力ディレクトリ> <リリースのタグ>
# - 元にした CSV が datasets/rs-v0/inputs.json の記録と同じで、今の規則で伏せる名前が残っていないことを確かめる（release-rs-spend.ts）。違えば止まる。
# - datasets/rs-spend-v0/manifest.json を書き直す。
set -euo pipefail

raw=${1:?usage: build.sh <rawDir> <workDir> <outDir> <tag>}
work=${2:?}
out=${3:?}
tag=${4:?}
mkdir -p "$work"
tar -xzf "$raw/rs-spend-v0.tar.gz" -C "$work"
node packages/pipeline/src/migrate/release-rs-spend.ts "$work" "$raw/rs-spend-v0.tar.gz" datasets/terms.json datasets/rs-v0/inputs.json "$out" "$tag"
cp "$out/manifest.json" datasets/rs-spend-v0/manifest.json
