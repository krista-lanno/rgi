"use client";

import { useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import clsx from "clsx";
import type { ActionState } from "@/app/actions";
import { Button } from "./ui";

export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className} aria-busy={pending}>
      {children}
      {state && (
        <p role="status" className={clsx("mt-2 text-xs", state.ok ? "text-up" : "text-down")}>
          {state.message}
        </p>
      )}
    </form>
  );
}

export function Submit({ children, variant = "primary", size = "md", className }: { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending} className={className}>
      {pending ? "Working…" : children}
    </Button>
  );
}

/** Button that calls a no-argument server action and shows its result message. */
export function ActionButton({ action, children, variant = "secondary", size = "sm", className, pendingLabel = "Working…" }: { action: () => Promise<ActionState | void>; children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; className?: string; pendingLabel?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await action();
            setMsg(r ?? null);
          })
        }
      >
        {pending ? pendingLabel : children}
      </Button>
      {msg && <span role="status" className={clsx("max-w-xs text-[11px]", msg.ok ? "text-up" : "text-down")}>{msg.message}</span>}
    </span>
  );
}
