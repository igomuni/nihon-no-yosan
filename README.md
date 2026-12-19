# inputs/mof-history-v0

GitHub Actions の `dataset-release`（mof-history-v0）が読む、財務省の予算書・決算書データベース（www.bb.mof.go.jp）の元ファイル。サイトが Actions のサーバーに 404 を返すため、日本から取ったものを、手を加えずに `mof-history-inputs.tar.gz`（`zip/`: CSV の zip 66 本、`xml/mof_{年}/xml/`: 予算書【XML版】の目次と XML 7,599 件）にまとめて置く。照合は main の `scripts/datasets/mof-history-v0/fetch.ts` と各 CLI の build（`datasets/mof-history-v0/inputs.json`・`jikou-inputs.json`・`jikou-hosei-inputs.json`）。
