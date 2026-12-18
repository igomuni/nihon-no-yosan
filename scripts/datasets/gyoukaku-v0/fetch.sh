#!/usr/bin/env bash
# 昔の行政事業レビュー（gyoukaku-v0）の元ファイル 10 個を、datasets/gyoukaku-v0/inputs.json の URL から取ってくる。仕様: docs/guides/gyoukaku.md
#
# 使い方: bash scripts/datasets/gyoukaku-v0/fetch.sh <保存先のディレクトリ> [元ファイルを置いたリリースのタグ]
# - 環境変数 REFRESH_INPUTS=true のときは、照合せずに取り、inputs.json を取ったファイルで書き直す（サイトのファイルが差し替わったとき）。
# - www.gyoukaku.go.jp は、curl の既定の User-Agent に 404 を返す（2026-12-19）。ブラウザの User-Agent で取る。
# - 取ったファイルは、inputs.json の SHA-256・バイト数と照合する。違えば止まる（サイトのファイルが差し替わったときは、record から作り直す）。
# - サイトから取れなかったファイルは、2 番目の引数のリリースに同じ名前のファイルがあれば、そこから取る（無ければ止まる）。
set -euo pipefail

dest=${1:?usage: fetch.sh <destDir> [fallbackReleaseTag]}
refresh=${REFRESH_INPUTS:-false}
fallback=${2:-}
inputs=datasets/gyoukaku-v0/inputs.json
ua='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
mkdir -p "$dest"

# 1 行 = 名前<TAB>URL<TAB>SHA-256<TAB>バイト数
node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const [f, e] of Object.entries(r.inputs)) console.log([f, e.url, e.sha256, e.bytes].join("\t"));
' "$inputs" > "$dest/.list"

failed=()
while IFS=$'\t' read -r file url sha bytes; do
  ok=0
  for attempt in 1 2 3; do
    if curl -fsSL --retry 2 --connect-timeout 30 -A "$ua" -o "$dest/$file" "$url"; then ok=1; break; fi
    echo "::warning::$file の取得に失敗（$attempt 回目）: $url"
    sleep $((attempt * 10))
  done
  if [ "$ok" = 1 ] && [ "$refresh" = true ]; then
    echo "$file: サイトから取得（照合しない）"
  elif [ "$ok" = 1 ]; then
    echo "$sha  $dest/$file" | sha256sum --check --quiet || { echo "::error::$file が inputs.json の SHA-256 と違う（サイトのファイルが差し替わった可能性）"; exit 1; }
    [ "$(stat -c %s "$dest/$file")" = "$bytes" ] || { echo "::error::$file のバイト数が inputs.json と違う"; exit 1; }
    echo "$file: サイトから取得、照合済み"
  else
    rm -f "$dest/$file"
    failed+=("$file")
  fi
done < "$dest/.list"

if [ ${#failed[@]} -gt 0 ] && [ "$refresh" != true ]; then
  if [ -z "$fallback" ]; then echo "::error::サイトから取れなかった: ${failed[*]}"; exit 1; fi
  for file in "${failed[@]}"; do
    gh release download "$fallback" --pattern "$file" --dir "$dest" --clobber || { echo "::error::$file をサイトからもリリース $fallback からも取れなかった"; exit 1; }
    line=$(grep -P "^\Q$file\E\t" "$dest/.list")
    sha=$(cut -f3 <<<"$line")
    echo "$sha  $dest/$file" | sha256sum --check --quiet || { echo "::error::リリース $fallback の $file が inputs.json と違う"; exit 1; }
    echo "$file: リリース $fallback から取得、照合済み"
  done
fi
rm -f "$dest/.list"

if [ "$refresh" = true ]; then
  if [ ${#failed[@]} -gt 0 ]; then echo "::error::inputs.json を書き直すには、10 ファイル全部をサイトから取る必要がある: ${failed[*]}"; exit 1; fi
  node packages/pipeline/src/gyoukaku/convert-cli.ts record "$dest" "$inputs" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  git diff --stat -- "$inputs" || true
fi
