import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Team Sign In — Business Blueprint Ops Calendar" },
      {
        name: "description",
        content:
          "Sign in to the Business Blueprint operations calendar to add, edit or reschedule team events.",
      },
      { property: "og:title", content: "Team Sign In — Business Blueprint Ops Calendar" },
      {
        property: "og:description",
        content: "Sign in to manage events on the Business Blueprint operations calendar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const finishSignIn = () => {
    const destination = sessionStorage.getItem("leave-review-return");
    sessionStorage.removeItem("leave-review-return");
    if ((destination?.startsWith("/leave-review?") || destination === "/command") && !destination.startsWith("//")) window.location.assign(destination);
    else void navigate({ to: "/", replace: true });
  };
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) finishSignIn();
    });
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return toast.error(error.message);
      finishSignIn();
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      setBusy(false);
      if (error) return toast.error(error.message);
      if (!data.session) return toast.success("Check your email to confirm your account.");
      finishSignIn();
    }
  };

  // Google sign-in goes straight through Supabase so it works on any host (Vercel included),
  // not only behind Lovable's login service. Google sends the person back to this page,
  // where the session check above finishes the sign-in.
  const google = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth` },
    });
    if (error) toast.error("Google sign-in failed. Please try again.");
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10 font-sans">
      <div className="w-full max-w-sm card-elevated rounded-2xl p-7">
        <img src="/bb-logo.png" alt="Business Blueprint" className="mb-6 h-7 w-auto" />
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {mode === "signin" ? "Team sign in" : "Create your account"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The calendar is viewable by everyone. Sign in to manage events.
        </p>

        <Button variant="outline" className="mt-6 w-full" onClick={google}>
          Continue with Google
        </Button>

        <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-widest text-muted-foreground">
          <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@businessblueprint.com"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy} className="mt-1">
            {mode === "signin" ? "Sign in" : "Create account"}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          className="mt-5 w-full text-center text-sm text-muted-foreground hover:text-foreground"
        >
          {mode === "signin" ? (
            <>
              Need an account? <span className="font-medium text-primary">Sign up</span>
            </>
          ) : (
            <>
              Already have an account? <span className="font-medium text-primary">Sign in</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => navigate({ to: "/" })}
          className="mt-2 w-full text-center text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to the calendar
        </button>
      </div>
    </main>
  );
}
