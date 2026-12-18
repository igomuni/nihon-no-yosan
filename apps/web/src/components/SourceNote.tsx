/** 出典と加工の表示（全画面の下に出す。PDL1.0 の出典の記載・加工したことの記載）。詳細は「出典と利用条件」 */
export function SourceNote({ rs = false, rsOld = false, procurement = false }: { /** RS（行政事業レビュー）のデータを出している画面 */ rs?: boolean; /** 昔の行政事業レビュー（行革事務局の主要事項のデータベース）の年度も出している画面 */ rsOld?: boolean; /** 調達ポータルの落札実績だけを出している画面（予算書・概算要求書のデータは出さない） */ procurement?: boolean }) {
  if (procurement) {
    return (
      <footer className="shrink-0 border-t border-neutral-200 px-3 py-1.5 text-[11px] text-neutral-500 dark:border-neutral-800">
        出典: 調達ポータル（https://www.p-portal.go.jp/）「落札実績オープンデータ」を加工して作成。国や各府省が作成した加工していない情報ではありません。
        <a href="#/about" className="ml-1 text-emerald-700 underline dark:text-emerald-400">出典と利用条件</a>
      </footer>
    );
  }
  return (
    <footer className="shrink-0 border-t border-neutral-200 px-3 py-1.5 text-[11px] text-neutral-500 dark:border-neutral-800">
      出典: 各府省・機関の歳出概算要求書、財務省「予算書・決算書データベース」{rs ? '、行政事業レビュー見える化サイト（https://rssystem.go.jp）' : ''}{rs && rsOld ? '、行政改革・効率化推進事務局ホームページ（https://www.gyoukaku.go.jp/index.html）の「行政事業レビューシートの主要事項のデータベース」' : ''}を加工して作成。国や各府省が作成した加工していない情報ではありません。
      <a href="#/about" className="ml-1 text-emerald-700 underline dark:text-emerald-400">出典と利用条件</a>
    </footer>
  );
}
