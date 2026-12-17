import { friendlyError } from "@/lib/friendly-error";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

const MIN_LENGTH = 8;

/** Lets a signed-in person replace their password. The current password is checked first,
 *  so someone using an unattended signed-in browser can't change it. */
export function ChangePasswordDialog({
  email,
  trigger,
  open: openProp,
  onOpenChange,
}: {
  email: string;
  /** Custom button to open the dialog (defaults to an outline pill); null for no button (opened from a menu). */
  trigger?: React.ReactElement | null;
  /** Control it from outside (e.g. an account menu item). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [openInner, setOpenInner] = useState(false);
  const open = openProp ?? openInner;
  const setOpen = (o: boolean) => (onOpenChange ? onOpenChange(o) : setOpenInner(o));
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setCurrent("");
    setNext("");
    setRepeat("");
    setError(null);
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    if (next.length < MIN_LENGTH)
      return setError(`The new password needs at least ${MIN_LENGTH} characters.`);
    if (next !== repeat) return setError("The two new passwords don't match.");
    if (next === current) return setError("The new password is the same as the current one.");
    setSaving(true);
    try {
      const check = await supabase.auth.signInWithPassword({ email, password: current });
      if (check.error) return setError("Your current password isn't right.");
      const { error: updateError } = await supabase.auth.updateUser({ password: next });
      if (updateError)
        return setError(friendlyError(updateError, "Couldn't change your password. Try again."));
      toast.success("Password changed. Use the new one next time you sign in.");
      setOpen(false);
      reset();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      {trigger !== null && (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button variant="outline" size="sm" className="rounded-full">
              <KeyRound className="size-4" /> Change password
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>For {email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="pw-current">Current password</Label>
            <Input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pw-new">New password</Label>
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_LENGTH}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">At least {MIN_LENGTH} characters.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pw-repeat">New password again</Label>
            <Input
              id="pw-repeat"
              type="password"
              autoComplete="new-password"
              required
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Change password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
