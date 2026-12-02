"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});

  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-3">
      <input
        name="email"
        type="email"
        autoComplete="email"
        placeholder="Email"
        required
        className="rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent"
      />
      <input
        name="password"
        type="password"
        autoComplete="current-password"
        placeholder="Password"
        required
        className="rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent"
      />
      {state.error && <p className="text-sm text-red-500">{state.error}</p>}
      <button
        disabled={pending}
        className="rounded-lg bg-foreground px-3 py-2 font-medium text-background disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
