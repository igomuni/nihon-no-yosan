#!/usr/bin/env bash
# 昔の行政事業レビュー（gyoukaku-v0）のデータセットを、元ファイルから作り、リリースに置く tar.gz と release.json にまとめる。仕様: docs/guides/gyoukaku.md、docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/gyoukaku-v0/build.sh <元ファイルのディレクトリ> <作業ディレクトリ> <出力ディレクトリ> <リリースのタグ>
# - 変換（全年度）→ 名前を伏せる → datasets/gyoukaku-v0/manifest.json を書き直す → tar.gz と release.json を <出力ディレクトリ> に作る。
# - 確認の数（check-cli）は <出力ディレクトリ>/checks/ に置く。
# - 作業ディレクトリの anomalies.csv（元のセルの文字をそのまま持つ）は、tar.gz に入らない。配らない。
set -euo pipefail

raw=${1:?usage: build.sh <rawDir> <workDir> <outDir> <tag>}
work=${2:?}
out=${3:?}
tag=${4:?}
node_big=(node --max-old-space-size=6144)

for y in 2014 2015 2016 2017 2018 2019 2020 2021 2022 2023; do
  "${node_big[@]}" packages/pipeline/src/gyoukaku/convert-cli.ts build "$raw" datasets/gyoukaku-v0/inputs.json "$work" "$y"
done
"${node_big[@]}" packages/pipeline/src/gyoukaku/convert-cli.ts redact "$work"
node packages/pipeline/src/gyoukaku/convert-cli.ts manifest "$work" datasets/terms.json datasets/gyoukaku-v0/manifest.json
"${node_big[@]}" packages/pipeline/src/gyoukaku/check-cli.ts "$work" "$out/checks"
node packages/pipeline/src/migrate/package-gyoukaku.ts "$work" datasets/gyoukaku-v0/manifest.json datasets/terms.json "$out" "$tag"
cp datasets/gyoukaku-v0/manifest.json "$out/manifest.json"
