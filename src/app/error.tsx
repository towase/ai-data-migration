"use client";

import Link from "next/link";

// 想定外の例外（データベースの読み書きの失敗など）で画面が壊れたときの受け皿。
// 本番では Server Component の例外の内容はブラウザに渡らないので、次の操作だけを案内する。
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-12">
      <h1 className="text-2xl font-bold">画面を表示できませんでした</h1>
      <p className="text-slate-700">
        予期しないエラーが起きました。もう一度読み込んでも直らない場合は、CSV
        をアップロードし直してください。
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          もう一度読み込む
        </button>
        <Link
          href="/"
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-100"
        >
          アップロードの画面へ
        </Link>
      </div>
    </main>
  );
}
