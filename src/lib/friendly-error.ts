/* Turns raw server and database errors into plain words people can act on. Messages the app wrote itself (plain
   sentences) pass through unchanged; technical ones (SQL, codes, stack-like text) become a short explanation. */

const RULES: [RegExp, string][] = [
  // Sign-in and accounts (Supabase Auth)
  [
    /invalid login credentials/i,
    "That email and password don't match. Check them, or use “Forgot password?”.",
  ],
  [/email not confirmed/i, "Confirm your email first: open the link we sent you, then sign in."],
  [
    /user already registered|already been registered/i,
    "There's already an account with that email. Sign in instead, or use “Forgot password?”.",
  ],
  [
    /password should be at least|password.*(too short|at least \d+)/i,
    "Use a password of at least 6 characters.",
  ],
  [
    /same.*password|new password should be different/i,
    "Choose a password that's different from your old one.",
  ],
  [
    /rate limit|too many requests|security purposes.*after/i,
    "Too many tries in a short time. Wait a minute, then try again.",
  ],
  [
    /auth session missing|jwt expired|invalid jwt|refresh token/i,
    "Your sign-in has expired. Sign in again, then retry.",
  ],
  [/unable to validate email|invalid email/i, "That doesn't look like a valid email address."],
  // Connection
  [
    /failed to fetch|network ?error|load failed|networkerror|fetch failed|timed? ?out|aborted/i,
    "Couldn't reach the server. Check your connection and try again.",
  ],
  // Database
  [
    /row-level security|permission denied|not allowed|42501/i,
    "You don't have permission to do that. If you think you should, ask an admin.",
  ],
  [/duplicate key|already exists|23505/i, "That already exists, so it wasn't added again."],
  [
    /violates foreign key|23503/i,
    "Something this depends on was changed or removed. Reload the page and try again.",
  ],
  [
    /violates not-null|null value in column|23502/i,
    "A required field is empty. Fill it in and try again.",
  ],
  [
    /violates check constraint|23514/i,
    "One of the values isn't allowed. Check the form and try again.",
  ],
  [
    /could not find the function|PGRST202|42883|schema cache/i,
    "This needs a database update that hasn't been run yet. Ask an admin.",
  ],
  [
    /\b5\d\d\b.*(error|status)|internal server error|bad gateway|service unavailable/i,
    "The server had a problem. Try again in a moment.",
  ],
];

/** Looks technical: SQL words, error codes, JSON, or very long. Such text isn't shown as-is. */
const TECHNICAL =
  /\b(sql|pgrst\w*|postgres\w*|relation|column|constraint|syntax|rpc|jwt|uuid|null value|stack trace|undefined|exception|TypeError)\b|[{}[\]<>]/i;
/** Database error codes like 42501 or P0001. */
const CODE = /\b\d{5}\b|\bP\d{4}\b/;

export function friendlyError(e: unknown, fallback = "Something went wrong. Try again."): string {
  const raw = (e instanceof Error ? e.message : typeof e === "string" ? e : "").trim();
  if (!raw) return fallback;
  for (const [re, text] of RULES) if (re.test(raw)) return text;
  return TECHNICAL.test(raw) || CODE.test(raw) || raw.length > 220 ? fallback : raw;
}
