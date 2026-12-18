#!/usr/bin/env bash
# 過去年度の予算書・決算書のデータセット（mof-history-v0）を、元ファイルから作り、リリースに置く tar.gz と release.json にまとめる。仕様: docs/guides/mof-history.md、docs/guides/web-publish.md
#
# 使い方: bash scripts/datasets/mof-history-v0/build.sh <元ファイルのディレクトリ（fetch.ts の保存先）> <作業ディレクトリ> <出力ディレクトリ> <リリースのタグ>
# - 項・目（CSV の zip、FY2014〜FY2022）→ 当初の事項（XML、FY2017〜FY2022）→ 補正の事項（XML、FY2017〜FY2026）の順に作る。どれも、記録（inputs.json など）と違えば止まる。
# - 補正の事項の FY2023・FY2024 の突き合わせに、基準データ（reference-v0。datasets/reference-v0/release.json のタグ）を使う。リリースから取り、SHA-256 を照合する。
# - datasets/mof-history-v0/manifest.json を書き直す。
set -euo pipefail

raw=${1:?usage: build.sh <rawDir> <workDir> <outDir> <tag>}
work=${2:?}
out=${3:?}
tag=${4:?}
ds="$work/mof-history-v0"
ref="$work/reference-v0"
mkdir -p "$ds" "$ref" "$out"

# 基準データ（突き合わせ用）
reftag=$(node -p "require('./datasets/reference-v0/release.json').tag")
if [ ! -f "$work/reference-v0.tar.gz" ]; then
  gh release download "$reftag" --pattern reference-v0.tar.gz --dir "$work"
fi
echo "$(node -p "require('./datasets/reference-v0/release.json').sha256")  $work/reference-v0.tar.gz" | sha256sum --check --quiet
tar -xzf "$work/reference-v0.tar.gz" -C "$ref" 2>/dev/null

node packages/pipeline/src/build/mof-archive-cli.ts build "$raw/zip" datasets/mof-history-v0/inputs.json "$ds" 2014 2015 2016 2017 2018 2019 2020 2021 2022
node packages/pipeline/src/build/mof-jikou-cli.ts build "$raw/xml" datasets/mof-history-v0/jikou-inputs.json "$ds" 2017 2018 2019 2020 2021 2022
node packages/pipeline/src/build/mof-jikou-hosei-cli.ts build "$raw/xml" datasets/mof-history-v0/jikou-hosei-inputs.json "$ds" --reference="$ref" 2017 2018 2019 2020 2021 2022 2023 2024 2025 2026
cp "$ds/manifest.json" datasets/mof-history-v0/manifest.json
node packages/pipeline/src/migrate/package-history.ts "$ds" datasets/mof-history-v0/manifest.json datasets/terms.json "$out" "$tag"
cp datasets/mof-history-v0/manifest.json "$out/manifest.json"
