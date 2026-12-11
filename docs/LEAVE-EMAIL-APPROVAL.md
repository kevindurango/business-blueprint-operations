---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-11
---

# Leave approval by email (n8n)

When a team member submits leave in the Team calendar, the leave reviewers (Monica and Joshua) get an email.
A reviewer can **approve or decline by replying**: "Approved", "Yes, that's fine", a thumbs up → approved;
"Declined", "No, sorry, we're short that week" → declined. The calendar updates straight away and the requester gets
the usual in-app notification. Anything unclear (a question, a conditional yes) changes nothing, and the reviewer is
asked to reply "Approved" or "Declined", or to review it in the calendar.

The n8n workflow is `docs/n8n/n8n-leave-approval.json` (no credentials or keys inside; also keep a copy in bb-hub
under `brands/business-blueprint/automations/n8n/`). The database side is
`db/migrations/20261203_01_leave_email_approval.sql` and `db/migrations/20261211_06_leave_decline_by_email.sql`.

## How it fits together

1. **Supabase database webhook** on `custom_events` calls the n8n webhook on every insert or update.
2. **n8n** keeps only new or re-dated **pending leave** and emails the reviewers from a Gmail account. The subject
   carries a reference, e.g. `[Leave custom-1234…]`.
3. **n8n checks that Gmail inbox every minute** for replies that have the reference and come **from a reviewer's
   address**. The quoted original email is removed, then an n8n **AI Agent** (with the chat model you attach) classifies
   the reply as approve, decline or unclear. A Structured Output Parser keeps its answer to exactly those three.
4. **Approve or decline:** n8n calls `review_leave_by_email` in the database with n8n's secret key and the decision.
   The function checks again that the sender is a reviewer, decides only a request that is still pending (exactly
   like the calendar's Approve / Decline buttons) and notifies the requester. A second reply, or one for a request
   already decided in the calendar, changes nothing.
5. n8n replies to the reviewer to confirm what happened.

Reviewers are listed in one place in the database, `leave_reviewer_emails()`, used by the app and by email approval.
The n8n Code nodes have the same list (`APPROVERS`). Keep both in step.

## Setting it up

1. **Database:** run `db/migrations/20261203_01_leave_email_approval.sql`, then
   `db/migrations/20261211_06_leave_decline_by_email.sql`, in Supabase → SQL Editor.
2. **Import** `n8n-leave-approval.json` into n8n (Workflows → Import from file).
3. **Credentials in n8n** (the file contains none):
   - *Leave submitted (Supabase webhook)*: a **Header Auth** credential, e.g. name `x-webhook-secret`, value a long
     random string.
   - *Email the reviewers*, *Reviewer replied*, *Reply to the reviewer*: a **Gmail** credential for the mailbox that
     sends the emails and receives replies (e.g. an ops@ address).
   - *Approve or decline? (AI Agent)*: attach a **Chat Model** node underneath it (click the + under "Chat Model"),
     e.g. OpenRouter, OpenAI, Anthropic or Gemini, with its credential. A fast, low-cost model is enough.
   - *Record it in the calendar*: a **Header Auth** credential with name `apikey` and the Supabase **secret** key
     (`sb_secret_…`, Project Settings → API Keys). Keep it only in n8n.
4. **Settings:** in the Code nodes *New leave to approve?* and *Read reviewer reply*, check `APPROVERS`. (The
   emails contain no links, so no calendar address is needed.)
5. **Activate** the workflow and copy the webhook's **Production URL**.
6. **Supabase → Database → Webhooks → Create a new hook:** table `custom_events`, events **Insert** and **Update**,
   type HTTP Request, method POST, URL = the n8n Production URL, and an HTTP header with the same name and value as
   the Header Auth credential from step 3.
7. **Test:** submit a short leave request in the Team calendar, reply "Approved" (or "Declined") from a reviewer's
   mailbox, and check the calendar within a couple of minutes.

## Notes

- Replies can approve or decline. A decline by mistake is changed in the team calendar (Team view → the request).
- Replies must keep the `[Leave …]` reference in the subject and come from a reviewer's own address.
- Each classified reply is one small request to the chat model you attach. Anything the agent can't classify
  clearly counts as "unclear", so nothing is approved or declined by accident.
