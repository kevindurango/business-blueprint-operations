import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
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

/* Sign-in page in the 2027 brand style: navy panel with sparkles and the pink "tape", condensed capitals with an
   outlined second line, a brush-script accent, and the mid blue → aqua gradient. */

const NAVY = "#00254C";
const COND = { fontFamily: '"Barlow Condensed", "DIN Pro Condensed", "DIN Condensed", sans-serif' };
const SCRIPT = { fontFamily: '"Caveat Brush", "Better Times", cursive' };

function Sparkle({ className, color }: { className?: string; color: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill={color}>
      <path d="M12 0C12.9 8 15.9 11.1 24 12C15.9 12.9 12.9 16 12 24C11.1 16 8 12.9 0 12C8 11.1 11.1 8 12 0Z" />
    </svg>
  );
}

function Tape() {
  const words = ["Plan", "Deliver", "Grow"];
  return (
    <div
      aria-hidden
      className="pointer-events-none relative -mx-10 mb-12 mt-4 rotate-[-6deg] bg-[#E0506E] py-2 shadow-lg lg:absolute lg:inset-x-[-2.5rem] lg:bottom-14 lg:m-0"
    >
      <div
        className="flex gap-6 whitespace-nowrap text-2xl font-extrabold uppercase tracking-wide text-[#00254C]"
        style={COND}
      >
        {[...Array(4)].flatMap((_, r) =>
          words.map((w, j) => (
            <span key={`${r}-${j}`} className="flex items-center gap-6">
              <span className={j % 2 ? "text-transparent [-webkit-text-stroke:1.2px_#00254C]" : ""}>
                {w}
              </span>
              <Sparkle className="size-4" color={NAVY} />
            </span>
          )),
        )}
      </div>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  invalid,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? "text" : "password"}
          required
          minLength={6}
          autoComplete={autoComplete}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className={`h-11 pr-11 ${invalid ? "border-[#F15B43] focus-visible:ring-[#F15B43]" : ""}`}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const finishSignIn = () => {
    const destination = sessionStorage.getItem("leave-review-return");
    sessionStorage.removeItem("leave-review-return");
    if (
      (destination?.startsWith("/leave-review?") || destination === "/command") &&
      !destination.startsWith("//")
    )
      window.location.assign(destination);
    else void navigate({ to: "/", replace: true });
  };
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";
  const mismatch = signup && confirm.length > 0 && confirm !== password;

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) finishSignIn();
    });
  }, [navigate]);

  const switchMode = () => {
    setMode(signup ? "signin" : "signup");
    setConfirm("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signup && password !== confirm) return toast.error("The passwords don't match.");
    setBusy(true);
    if (!signup) {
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

  return (
    <main
      className="relative min-h-screen overflow-hidden font-sans text-white"
      style={{
        backgroundColor: NAVY,
        backgroundImage:
          "radial-gradient(60rem 40rem at 85% 10%, rgba(0,189,221,0.18), transparent 60%), radial-gradient(50rem 35rem at 0% 100%, rgba(0,119,193,0.35), transparent 60%)",
      }}
    >
      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-4 py-10 sm:px-8 lg:grid-cols-[1.1fr_minmax(0,26rem)] lg:gap-16">
        {/* Brand side */}
        <section className="relative">
          <img src="/bb-logo-light.png" alt="Business Blueprint" className="h-7 w-auto sm:h-8" />
          <Sparkle className="absolute -top-2 right-6 hidden size-14 sm:block" color="#00BDDD" />
          <h1
            className="mt-8 text-[3.4rem] font-extrabold uppercase leading-[0.88] sm:mt-12 sm:text-7xl lg:text-8xl"
            style={COND}
          >
            <span className="block">{signup ? "Join the" : "Team"}</span>
            <span className="block text-transparent [-webkit-text-stroke:2px_#fff]">
              {signup ? "Team" : "Sign in"}
            </span>
          </h1>
          <div className="mt-3 flex items-center gap-3">
            <span className="-rotate-3 text-5xl text-[#00BDDD] sm:text-6xl" style={SCRIPT}>
              2027
            </span>
            <Sparkle className="size-7" color="#FF2F92" />
            <Sparkle className="size-5" color="#92CB73" />
          </div>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#cfe3f3]">
            The operations calendar and Command Centre for the Business Blueprint team. The calendar
            is open to everyone; sign in to manage events, leave and your work.
          </p>
        </section>

        {/* Form card */}
        <section className="relative">
          <div className="rounded-2xl bg-white p-6 text-[#00254C] shadow-[0_30px_80px_rgba(0,0,0,0.35)] sm:p-8">
            <div className="mb-1 h-1.5 w-14 rounded-full bg-gradient-to-r from-[#0077C1] to-[#00BDDD]" />
            <h2
              className="mt-4 text-3xl font-bold uppercase leading-none tracking-wide"
              style={COND}
            >
              {signup ? "Create your account" : "Welcome back"}
            </h2>
            <p className="mt-2 text-sm text-[#4B5D73]">
              {signup
                ? "Use your work email. You'll confirm it by email before signing in."
                : "Sign in with your work email and password."}
            </p>

            <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@businessblueprint.com"
                  className="h-11"
                />
              </div>
              <PasswordField
                id="password"
                label="Password"
                value={password}
                onChange={setPassword}
                autoComplete={signup ? "new-password" : "current-password"}
              />
              {signup && (
                <div className="grid gap-1.5">
                  <PasswordField
                    id="confirm-password"
                    label="Confirm password"
                    value={confirm}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    invalid={mismatch}
                    describedBy="confirm-hint"
                  />
                  <p
                    id="confirm-hint"
                    aria-live="polite"
                    className={`text-xs ${mismatch ? "text-[#C2412D]" : "text-[#4B5D73]"}`}
                  >
                    {mismatch
                      ? "The passwords don't match yet."
                      : confirm && confirm === password
                        ? "✓ Passwords match."
                        : "At least 6 characters. Type it again to confirm."}
                  </p>
                </div>
              )}
              <Button
                type="submit"
                disabled={busy || mismatch || (signup && !confirm)}
                className="mt-1 h-11 rounded-full border-0 bg-gradient-to-r from-[#0077C1] to-[#00BDDD] text-base font-bold uppercase tracking-wider text-white shadow-[0_10px_24px_rgba(0,119,193,0.35)] hover:opacity-95"
                style={COND}
              >
                {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
              </Button>
            </form>

            <button
              type="button"
              onClick={switchMode}
              className="mt-5 w-full text-center text-sm text-[#4B5D73] hover:text-[#00254C]"
            >
              {signup ? (
                <>
                  Already have an account?{" "}
                  <span className="font-semibold text-[#0077C1]">Sign in</span>
                </>
              ) : (
                <>
                  Need an account? <span className="font-semibold text-[#0077C1]">Sign up</span>
                </>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate({ to: "/" })}
            className="mx-auto mt-5 flex items-center gap-1.5 text-sm font-medium text-[#cfe3f3] hover:text-white"
          >
            <ArrowLeft className="size-4" /> Back to the calendar
          </button>
        </section>
      </div>
      <Tape />
    </main>
  );
}
