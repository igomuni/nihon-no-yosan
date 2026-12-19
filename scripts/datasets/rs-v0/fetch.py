"""RS（行政事業レビュー見える化サイト）の CSV の ZIP を取り、展開して、datasets/rs-v0/inputs.json と照合する。仕様: docs/guides/web-publish.md

使い方: python3 -I scripts/datasets/rs-v0/fetch.py <inputs.json> <保存先> [--zip-dir <ZIP を置いたディレクトリ>] [--refresh] [--only 1-2,2-1,2-2]
- inputs.json の版（editions）ごとに、記録された CSV の名前から ZIP の URL（zipUrl の <ファイル名> を CSV の名前から .csv を除いたものにする）を作り、
  ブラウザの User-Agent で取る（サイトは、既定の User-Agent を受け付けないことがある）。--zip-dir に同じ名前の ZIP があれば、そちらを使う。
- ZIP の中のファイル名は Shift-JIS（CP932）。UTF-8 のフラグが無い名前は cp437 → cp932 に直して読む。ZIP の中の CSV は 1 つだけ。
- 保存先には <版>/<CSV の名前> を置く（展開した CSV そのもの。手を加えない）。ZIP は <保存先>/_zips/<版>/ に置く。
- ZIP と CSV の SHA-256・バイト数が inputs.json と違えば止まる。--refresh のときは止まらずに、inputs.json の値を書き直す（サイトが出し直したとき）。
"""
import argparse
import hashlib
import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import zipfile

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def fetch(url: str) -> bytes:
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read()
                ctype = r.headers.get('Content-Type', '')
                if body[:4] != b'PK\x03\x04':
                    # ZIP でない（サイトが HTML などを返した）。取れなかったものとして、中身の手がかりを出す
                    head = body[:300].decode('utf-8', 'replace').replace('\n', ' ')
                    raise ValueError(f'ZIP でない応答: status={r.status} content-type={ctype} bytes={len(body)} final-url={r.geturl()} head={head!r}')
                return body
        except Exception as e:  # noqa: BLE001
            last = e
            print(f'::warning::取得に失敗（{attempt + 1} 回目）: {url}: {e}', file=sys.stderr)
            time.sleep((attempt + 1) * 10)
    raise SystemExit(f'::error::取れなかった: {url}: {last}')


def csv_in_zip(data: bytes, label: str) -> tuple[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = [i for i in z.infolist() if not i.is_dir()]
        if len(entries) != 1:
            raise SystemExit(f'::error::{label}: ZIP の中のファイルが 1 つでない: {len(entries)}')
        i = entries[0]
        name = i.filename
        if not i.flag_bits & 0x800:
            try:
                name = i.filename.encode('cp437').decode('cp932')
            except UnicodeError:
                pass  # cp437 で読んだ名前でない（UTF-8 のフラグが無くても、名前が UTF-8 などで読めている）
        body = z.read(i)
    return os.path.basename(name), body


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('inputs')
    ap.add_argument('dest')
    ap.add_argument('--zip-dir')
    ap.add_argument('--refresh', action='store_true')
    ap.add_argument('--only', help='取る CSV の頭（`,` でつなぐ。例 1-2,2-1,2-2）。無ければ全部')
    a = ap.parse_args()
    rec = json.load(open(a.inputs, encoding='utf-8'))
    problems: list[str] = []
    changed = 0
    for ed, e in rec['editions'].items():
        os.makedirs(os.path.join(a.dest, ed), exist_ok=True)
        zdir = os.path.join(a.dest, '_zips', ed)
        os.makedirs(zdir, exist_ok=True)
        for csv_name, info in e['inputs'].items():
            if a.only and not any(csv_name.startswith(p + '_') for p in a.only.split(',')):
                continue
            base = csv_name[:-4] if csv_name.endswith('.csv') else csv_name
            zip_name = base + '.zip'
            local = os.path.join(a.zip_dir, ed, zip_name) if a.zip_dir else None
            if local and os.path.exists(local):
                data = open(local, 'rb').read()
                where = f'{a.zip_dir}'
            else:
                url = e['zipUrl'].replace('<ファイル名>', urllib.parse.quote(base))
                data = fetch(url)
                where = 'サイト'
            open(os.path.join(zdir, zip_name), 'wb').write(data)
            inner, body = csv_in_zip(data, f'{ed}/{zip_name}')
            if inner != csv_name:
                problems.append(f'{ed}/{zip_name}: 中の名前が {inner}（記録は {csv_name}）')
                continue
            got = {'sha256': sha256(body), 'bytes': len(body), 'zipSha256': sha256(data), 'zipBytes': len(data)}
            same = all(info.get(k) == v for k, v in got.items())
            if not same:
                if a.refresh:
                    info.update(got)
                    changed += 1
                else:
                    problems.append(f'{ed}/{csv_name}: inputs.json と違う（サイトが出し直した可能性。--refresh で書き直す）')
                    continue
            open(os.path.join(a.dest, ed, csv_name), 'wb').write(body)
            print(f'{ed}/{csv_name}: {where}から取得、{"照合済み" if same else "記録を書き直した"}')
    if problems:
        for p in problems:
            print(f'::error::{p}', file=sys.stderr)
        raise SystemExit(1)
    if a.refresh and changed:
        with open(a.inputs, 'w', encoding='utf-8') as f:
            f.write(json.dumps(rec, ensure_ascii=False, indent=1) + '\n')
        print(f'inputs.json: {changed} ファイルの記録を書き直した（note の日付・説明は人が直す）')


if __name__ == '__main__':
    main()
