import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/friendly-error";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in · Business Blueprint" },
      {
        name: "description",
        content:
          "Sign in to the Business Blueprint operations calendar to add, edit or reschedule team events.",
      },
      { property: "og:title", content: "Sign in · Business Blueprint" },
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
        className="auth-marquee flex w-max gap-6 whitespace-nowrap text-2xl font-extrabold uppercase tracking-wide text-[#00254C]"
        style={COND}
      >
        {/* Two identical halves, so sliding by half loops seamlessly. */}
        {[...Array(8)].flatMap((_, r) =>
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

/** The floating sparkles: where (% of the page), size, colour, how far they move with the pointer, and their
 *  own drift and twinkle timing. Fixed, so the page looks the same on every visit. */
const FIELD: {
  x: number;
  y: number;
  size: number;
  color: string;
  depth: number;
  dur: number;
  delay: number;
  o: number;
}[] = [
  { x: 6, y: 14, size: 18, color: "#00BDDD", depth: 18, dur: 9, delay: 0, o: 0.95 },
  { x: 14, y: 72, size: 12, color: "#FF2F92", depth: 30, dur: 11, delay: -3, o: 0.95 },
  { x: 24, y: 34, size: 8, color: "#92CB73", depth: 12, dur: 8, delay: -5, o: 0.85 },
  { x: 33, y: 88, size: 14, color: "#00BDDD", depth: 24, dur: 12, delay: -1, o: 0.75 },
  { x: 44, y: 8, size: 10, color: "#FFFFFF", depth: 10, dur: 10, delay: -7, o: 0.7 },
  { x: 52, y: 58, size: 7, color: "#FF2F92", depth: 36, dur: 9, delay: -2, o: 0.75 },
  { x: 58, y: 22, size: 16, color: "#92CB73", depth: 22, dur: 13, delay: -6, o: 0.65 },
  { x: 66, y: 92, size: 9, color: "#FFFFFF", depth: 14, dur: 8, delay: -4, o: 0.65 },
  { x: 74, y: 6, size: 12, color: "#FF2F92", depth: 28, dur: 11, delay: -8, o: 0.9 },
  { x: 82, y: 46, size: 8, color: "#00BDDD", depth: 40, dur: 10, delay: -1, o: 0.85 },
  { x: 90, y: 80, size: 20, color: "#00BDDD", depth: 20, dur: 14, delay: -5, o: 0.75 },
  { x: 95, y: 26, size: 10, color: "#92CB73", depth: 32, dur: 9, delay: -3, o: 0.85 },
  { x: 3, y: 50, size: 9, color: "#FFFFFF", depth: 26, dur: 12, delay: -9, o: 0.6 },
  { x: 40, y: 70, size: 6, color: "#00BDDD", depth: 44, dur: 7, delay: -2, o: 0.75 },
];

const BURST_COLORS = ["#00BDDD", "#FF2F92", "#92CB73", "#FFFFFF"];
type Burst = { id: number; x: number; y: number };

/** Drifting glows, a soft spotlight that follows the pointer, and the sparkle field (moves with the pointer). */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="auth-glow absolute -right-40 -top-40 h-[40rem] w-[60rem] rounded-full"
        style={{ background: "radial-gradient(closest-side, rgba(0,189,221,0.22), transparent)" }}
      />
      <div
        className="auth-glow auth-glow-2 absolute -bottom-48 -left-48 h-[38rem] w-[52rem] rounded-full"
        style={{ background: "radial-gradient(closest-side, rgba(0,119,193,0.45), transparent)" }}
      />
      <div className="auth-spotlight absolute inset-0" />
      {FIELD.map((f, i) => (
        <div
          key={i}
          className="auth-layer absolute"
          style={
            { left: `${f.x}%`, top: `${f.y}%`, "--depth": `${f.depth}px` } as React.CSSProperties
          }
        >
          <div
            className="auth-sparkle"
            style={
              {
                "--dur": `${f.dur}s`,
                "--delay": `${f.delay}s`,
                "--tw": `${2.4 + (i % 4) * 0.7}s`,
                "--o": f.o,
                "--fx": `${(i % 2 ? -1 : 1) * (6 + (i % 3) * 4)}px`,
                "--fy": `${-10 - (i % 4) * 4}px`,
                "--fr": `${(i % 2 ? -1 : 1) * 30}deg`,
                width: f.size * 1.6,
                height: f.size * 1.6,
              } as React.CSSProperties
            }
          >
            <Sparkle color={f.color} className="block size-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A small burst of sparkles where someone clicks the background. */
function BurstAt({ b, onDone }: { b: Burst; onDone: () => void }) {
  return (
    <>
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2 + (b.id % 7) * 0.3;
        const r = 60 + (i % 3) * 26;
        return (
          <span
            key={i}
            aria-hidden
            className="auth-burst"
            onAnimationEnd={i === 0 ? onDone : undefined}
            style={
              {
                left: b.x,
                top: b.y,
                "--bx": `${Math.cos(a) * r}px`,
                "--by": `${Math.sin(a) * r}px`,
                "--br": `${(i % 2 ? -1 : 1) * 120}deg`,
              } as React.CSSProperties
            }
          >
            <Sparkle
              color={BURST_COLORS[i % BURST_COLORS.length]}
              className={i % 2 ? "size-4" : "size-6"}
            />
          </span>
        );
      })}
    </>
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
  // forgot: ask for a reset link · reset: arrived from that link, set a new password.
  const [mode, setMode] = useState<"signin" | "signup" | "forgot" | "reset">("signin");
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";
  // Moving assets: the pointer's position (as -1…1) goes into CSS variables, so nothing re-renders as it moves.
  const scene = useRef<HTMLElement>(null);
  const frame = useRef(0);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = scene.current;
    if (!el) return;
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = (e.clientY / window.innerHeight) * 2 - 1;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--px", x.toFixed(3));
      el.style.setProperty("--py", y.toFixed(3));
    });
  };
  const onPointerDown = (e: React.PointerEvent) => {
    // Only on the background: never on the form, buttons or links.
    if ((e.target as HTMLElement).closest("form, button, a, input, label, [data-no-burst]")) return;
    const box = scene.current?.getBoundingClientRect();
    if (!box) return;
    const id = Date.now() + Math.random();
    setBursts((bs) => [...bs.slice(-5), { id, x: e.clientX - box.left, y: e.clientY - box.top }]);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const forgot = mode === "forgot";
  const reset = mode === "reset";
  const twoPasswords = signup || reset;
  const mismatch = twoPasswords && confirm.length > 0 && confirm !== password;

  useEffect(() => {
    // From a password-reset email: stay here and ask for the new password (don't move on to the calendar).
    const fromReset =
      new URLSearchParams(window.location.search).has("reset") ||
      window.location.hash.includes("type=recovery");
    if (fromReset) setMode("reset");
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("reset");
    });
    if (!fromReset)
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session) finishSignIn();
      });
    return () => sub.subscription.unsubscribe();
  }, [navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (m: typeof mode) => {
    setMode(m);
    setConfirm("");
    setSent(false);
  };
  const switchMode = () => go(signup ? "signin" : "signup");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (twoPasswords && password !== confirm) return toast.error("The passwords don't match.");
    setBusy(true);
    if (forgot) {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth?reset=1`,
      });
      setBusy(false);
      // Same message whether or not the email has an account, so the form can't be used to check addresses.
      if (error && /rate limit|security purposes/i.test(error.message))
        return toast.error(friendlyError(error));
      setSent(true);
      return;
    }
    if (reset) {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setBusy(false);
        toast.error("This reset link has expired or was already used. Ask for a new one.");
        return go("forgot");
      }
      const { error } = await supabase.auth.updateUser({ password });
      setBusy(false);
      if (error)
        return toast.error(friendlyError(error, "Couldn't change your password. Try again."));
      toast.success("Password changed. You're signed in.");
      window.history.replaceState(null, "", "/auth");
      return finishSignIn();
    }
    if (!signup) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return toast.error(friendlyError(error, "Couldn't sign you in. Try again."));
      finishSignIn();
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      setBusy(false);
      if (error)
        return toast.error(friendlyError(error, "Couldn't create your account. Try again."));
      if (!data.session) return toast.success("Check your email to confirm your account.");
      finishSignIn();
    }
  };

  return (
    <main
      ref={scene}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      className="auth-scene relative min-h-screen overflow-hidden font-sans text-white"
      style={{ backgroundColor: NAVY }}
    >
      <Backdrop />
      {bursts.map((b) => (
        <BurstAt
          key={b.id}
          b={b}
          onDone={() => setBursts((bs) => bs.filter((x) => x.id !== b.id))}
        />
      ))}
      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-4 py-10 sm:px-8 lg:grid-cols-[1.1fr_minmax(0,26rem)] lg:gap-16">
        {/* Brand side */}
        <section className="relative">
          <img src="/bb-logo-light.png" alt="Business Blueprint" className="h-7 w-auto sm:h-8" />
          <div
            className="auth-layer absolute -top-2 right-6 hidden sm:block"
            style={{ "--depth": "26px" } as React.CSSProperties}
          >
            <Sparkle className="auth-spin size-14" color="#00BDDD" />
          </div>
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
            <span className="auth-wiggle text-5xl text-[#00BDDD] sm:text-6xl" style={SCRIPT}>
              2027
            </span>
            <Sparkle className="auth-spin size-7" color="#FF2F92" />
            <Sparkle className="auth-spin size-5 [animation-direction:reverse]" color="#92CB73" />
          </div>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#cfe3f3]">
            The operations calendar and Command Centre for the Business Blueprint team. The calendar
            is open to everyone; sign in to manage events, leave and your work.
          </p>
        </section>

        {/* Form card */}
        <section className="relative" data-no-burst>
          <div className="auth-card rounded-2xl bg-white p-6 text-[#00254C] shadow-[0_30px_80px_rgba(0,0,0,0.35)] sm:p-8">
            <div className="mb-1 h-1.5 w-14 rounded-full bg-gradient-to-r from-[#0077C1] to-[#00BDDD]" />
            <h2
              className="mt-4 text-3xl font-bold uppercase leading-none tracking-wide"
              style={COND}
            >
              {signup
                ? "Create your account"
                : forgot
                  ? "Reset your password"
                  : reset
                    ? "Choose a new password"
                    : "Welcome back"}
            </h2>
            <p className="mt-2 text-sm text-[#4B5D73]">
              {signup
                ? "Use your work email. You'll confirm it by email before signing in."
                : forgot
                  ? "Enter your work email and we'll send you a link to set a new password."
                  : reset
                    ? "Type your new password twice. You'll be signed in straight after."
                    : "Sign in with your work email and password."}
            </p>

            {forgot && sent ? (
              <div
                role="status"
                className="mt-6 rounded-xl bg-[#EAF8FC] p-4 text-sm text-[#00254C]"
              >
                <p className="font-semibold">Check your email</p>
                <p className="mt-1 text-[#4B5D73]">
                  If there's an account for {email.trim()}, a reset link is on its way. It can take
                  a minute; check your spam folder too.
                </p>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
                {!reset && (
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
                )}
                {!forgot && (
                  <div className="grid gap-1.5">
                    <PasswordField
                      id="password"
                      label={reset ? "New password" : "Password"}
                      value={password}
                      onChange={setPassword}
                      autoComplete={twoPasswords ? "new-password" : "current-password"}
                    />
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => go("forgot")}
                        className="justify-self-end text-xs font-semibold text-[#0077C1] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                )}
                {twoPasswords && (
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
                  disabled={busy || mismatch || (twoPasswords && !confirm)}
                  className="mt-1 h-11 rounded-full border-0 bg-gradient-to-r from-[#0077C1] to-[#00BDDD] text-base font-bold uppercase tracking-wider text-white shadow-[0_10px_24px_rgba(0,119,193,0.35)] hover:opacity-95"
                  style={COND}
                >
                  {busy
                    ? "Please wait…"
                    : signup
                      ? "Create account"
                      : forgot
                        ? "Send reset link"
                        : reset
                          ? "Save new password"
                          : "Sign in"}
                </Button>
              </form>
            )}

            {forgot || reset ? (
              <button
                type="button"
                onClick={() => {
                  if (reset) window.history.replaceState(null, "", "/auth");
                  go("signin");
                }}
                className="mt-5 w-full text-center text-sm font-semibold text-[#0077C1] hover:text-[#00254C]"
              >
                Back to sign in
              </button>
            ) : (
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
            )}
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
