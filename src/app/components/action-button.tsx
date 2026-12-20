"use client";

import { useActionState } from "react";
import type { ActionState } from "../actions";
import { ErrorMessage } from "./error-message";

type Props = {
  action: () => Promise<ActionState>;
  label: string;
  pendingLabel: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
};

const STYLES = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700",
  secondary: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100",
};

export function ActionButton({
  action,
  label,
  pendingLabel,
  variant = "primary",
  disabled = false,
}: Props) {
  const [state, formAction, pending] = useActionState<ActionState>(action, {
    error: null,
  });
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <button
        type="submit"
        disabled={disabled || pending}
        className={`self-start rounded-md px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${STYLES[variant]}`}
      >
        {pending ? pendingLabel : label}
      </button>
      <ErrorMessage error={state.error} />
    </form>
  );
}
