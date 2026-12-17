import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* One confirm dialog for the whole app. Call `confirmAction({...})` from anywhere: it resolves to `false` when
   cancelled, or `{ reason }` when confirmed (reason is "" unless the dialog asked for one).
   Mounted once in the root layout. */

export type ConfirmOptions = {
  title: string;
  description?: string;
  /** The confirm button's words, e.g. "Delete event". */
  confirm?: string;
  cancel?: string;
  /** Red confirm button, for deletes and other things that can't be taken back. */
  destructive?: boolean;
  /** Show an optional text box, e.g. a reason that goes in the email. */
  reason?: { label: string; placeholder?: string };
};
type Pending = ConfirmOptions & { resolve: (r: false | { reason: string }) => void };

let show: ((p: Pending) => void) | null = null;

export function confirmAction(opts: ConfirmOptions): Promise<false | { reason: string }> {
  return new Promise((resolve) => {
    // Not mounted (e.g. a test page): fall back to the browser's own confirm.
    if (!show) return resolve(window.confirm(opts.title) ? { reason: "" } : false);
    show({ ...opts, resolve });
  });
}

export function ConfirmHost() {
  const [p, setP] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const done = useRef(false);
  useEffect(() => {
    show = (next) => {
      done.current = false;
      setReason("");
      setP(next);
    };
    return () => {
      show = null;
    };
  }, []);
  const finish = (r: false | { reason: string }) => {
    if (!p || done.current) return;
    done.current = true;
    p.resolve(r);
    setP(null);
  };
  return (
    <AlertDialog open={!!p} onOpenChange={(o) => !o && finish(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{p?.title}</AlertDialogTitle>
          {p?.description ? <AlertDialogDescription>{p.description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        {p?.reason && (
          <label className="grid gap-1.5 text-sm font-medium">
            {p.reason.label}
            <Textarea
              rows={3}
              value={reason}
              maxLength={500}
              placeholder={p.reason.placeholder}
              onChange={(e) => setReason(e.target.value)}
              className="font-normal"
            />
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>
            {p?.cancel ?? "Cancel"}
          </AlertDialogCancel>
          <AlertDialogAction
            className={cn(p?.destructive && buttonVariants({ variant: "destructive" }))}
            onClick={() => finish({ reason: reason.trim() })}
          >
            {p?.confirm ?? "Confirm"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Declining leave: confirm, with an optional reason the person sees in their leave notice.
 *  Resolves to the reason ("" for none), or false when cancelled. */
export async function confirmDecline(who: string): Promise<string | false> {
  const r = await confirmAction({
    title: `Decline ${who}'s leave?`,
    description: "They'll be notified straight away. This can't be undone from here.",
    confirm: "Decline leave",
    destructive: true,
    reason: {
      label: "Reason (optional, shown to them)",
      placeholder: "e.g. It overlaps the conference week. Could you move it to the week after?",
    },
  });
  return r ? r.reason : false;
}
