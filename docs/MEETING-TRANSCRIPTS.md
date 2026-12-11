---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-10
---

# Meeting transcripts → tasks

Command Centre › **Meetings** (admins: team meetings) and **My work › Meetings** (everyone: their own meetings). Upload a transcript (.txt, .vtt, .srt, .docx or .pdf); an AI agent suggests
the follow-up tasks and who should do them; an admin reviews, edits and creates them.

## How it works

1. The app reads the file in the browser and saves the text in `cc_meetings` (admins only).
2. The app's server (a Vercel server function, `src/lib/cc/meetings.functions.ts`) sends it to the n8n workflow
   with the team list: each active person's id, name, job title and roles. The address and secret are Vercel
   environment variables, never in the browser. n8n's answer comes straight back, so a wrong secret or address
   shows on the meeting at once.
3. In n8n, an **AI Agent** node reads the meeting and the team list and lists the action items. Its model comes from
   **OpenRouter** (default `anthropic/claude-opus-5.5`; any OpenRouter model can be picked in the
   **OpenRouter Chat Model** node). A **Structured Output Parser** holds it to the task format and asks the model to
   fix a malformed answer once. n8n then calls the database function `cc_meeting_result` with the suggestions (or an
   error).
4. The Meetings page picks them up by itself. The admin unticks, edits and assigns, then **Create tasks**.
   Each task's description ends with the meeting's name and the quote it came from. Team members never see the
   transcript.

Cost: roughly 5–15 US cents per one-hour transcript with Claude Opus 5.5 (billed to the OpenRouter account's
credits). A cheaper model, such as `anthropic/claude-sonnet-5.5`, costs about half.

## Setting it up

1. **Database:** run `db/migrations/20261211_01_cc_meeting_transcripts.sql`, then
   `db/migrations/20261211_03_cc_meetings_sent_by_app.sql` (stops the database sending transcripts itself) and
   `db/migrations/20261211_04_cc_meeting_reply_token.sql` (lets n8n reply with a one-time code instead of the
   secret key) in Supabase → SQL Editor.
2. **n8n:** import `docs/n8n/n8n-meeting-transcript-tasks.json` (no credentials inside), then:
   - **Transcript from the Command Centre** (Webhook): Header Auth credential with name `x-webhook-secret` and a
     long random value (the webhook secret).
   - **OpenRouter Chat Model**: an *OpenRouter* credential with your OpenRouter API key; check the model.
   - **Send the tasks to the Command Centre** needs no credential: it calls `cc_meeting_reply` with the project's
     publishable key (public) and the one-time reply code the app sent with the transcript. Change the URL and the
     `apikey` header only if you use a different Supabase project.
   - Activate the workflow and copy the webhook's **Production URL**.
3. **Vercel:** Project → Settings → Environment Variables, for Production:
   - `N8N_MEETING_WEBHOOK_URL` = the Production URL
   - `N8N_MEETING_WEBHOOK_SECRET` = the same webhook secret (mark it Sensitive). Optional: leave it out only if the
     webhook node's Authentication is set to None (then anyone with the address could start the workflow).

   Then redeploy (Deployments → ⋯ → Redeploy) so the app picks them up.
4. **Test:** upload a short transcript. It should show "Tasks to review" within a minute. If sending fails, the
   meeting shows why (for example "n8n answered 403: the secret doesn't match"); fix it and click **Ask again**.

Save the n8n workflow in `bb-hub/brands/business-blueprint/automations/n8n/` as well (workspace rule).

## Notes

- "Ask again" re-sends the transcript (after an error, or for fresh suggestions); tasks already created stay.
- A 401/403 means the secret in Vercel and the webhook's Header Auth differ; a 404 means the workflow isn't active or
  the address is wrong.
- Deleting a meeting deletes its transcript; tasks created from it stay.
- The agent node's error output goes to **Report the error**, so an OpenRouter failure (wrong key, no credits, model
  unavailable) shows on the meeting as "Couldn't read it" with the reason.
- Scanned PDFs have no text to read: export the transcript as text instead.

## Team members' own meetings

Migration: `db/migrations/20261211_05_cc_meetings_for_team.sql`.

- Everyone on the team list has **Meetings** next to My work and Projects. They upload a transcript of a meeting
  they were in; the AI is asked only for *their* action items (the app adds that note to the transcript and sends
  only their name in the team list, so the n8n workflow doesn't change).
- Every suggested task goes to them: there's no assignee to choose, and the database creates the task for the
  signed-in person only (`cc_add_my_meeting_task`).
- Team members see only the meetings they uploaded. Admins see every meeting; team members' own meetings are
  marked "Own meeting".
