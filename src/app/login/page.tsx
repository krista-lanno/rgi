import { ActionForm, Submit } from "@/components/action-form";
import { Input } from "@/components/ui";
import { login } from "../actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-line bg-surface p-6">
      <h1 className="font-display text-2xl">Welcome back</h1>
      <p className="mt-1 text-sm text-muted">This dashboard is private.</p>
      <ActionForm action={login} className="mt-5 space-y-3">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Input type="password" name="password" placeholder="Password" required autoFocus autoComplete="current-password" />
        <Submit className="w-full">Sign in</Submit>
      </ActionForm>
    </div>
  );
}
