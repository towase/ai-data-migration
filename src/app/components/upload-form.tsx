"use client";

import { useActionState } from "react";
import { uploadAction, type ActionState } from "../actions";
import { ErrorMessage } from "./error-message";

export function UploadForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    uploadAction,
    { error: null },
  );
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm font-medium">
        顧客管理の CSV ファイル
        <input
          type="file"
          name="file"
          accept=".csv,text/csv"
          required
          className="rounded-md border border-slate-300 bg-white p-2 text-sm font-normal file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1"
        />
      </label>
      <p className="text-sm text-slate-600">
        UTF-8、1MB 以下、データ 5,000 行以下。1 行目を列名として読みます。
      </p>
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {pending ? "アップロード中…" : "アップロード"}
      </button>
      <ErrorMessage error={state.error} />
    </form>
  );
}
