import { UploadForm } from "./components/upload-form";

export default function Home() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">AI データ移行支援</h1>
        <p className="text-slate-700">
          顧客管理の CSV をアップロードすると、移行先のスキーマへのマッピングを AI
          が提案します。内容を確認・修正して承認すると、承認したルールで全件を変換できます。
        </p>
      </header>
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <UploadForm />
      </section>
      <p className="text-sm text-slate-600">
        AI に渡すのは列名、先頭の 5 行、区分の列の値の一覧だけです。学習用のため、架空のデータを使ってください。
      </p>
    </main>
  );
}
