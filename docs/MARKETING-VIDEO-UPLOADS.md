---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-16
---

# Marketing: video uploads and scheduling

Two roles in Command Centre › **Marketing**:

- **Video editors** (Jeffrey, Ryly): **+ New content** opens a short drawer: title, content type, the video
  (uploaded straight to Google Drive) and optional notes. **Submit for Scheduling** puts it in the
  **Ready to schedule** queue. Their **My submissions** list shows what's still waiting; once it's scheduled it
  leaves the list.
- **Scheduler** (Wayne): the **Schedule** tab pairs the queue with the calendar. Drag a card onto a day (or click
  **Schedule**), set the publish time (Sydney by default), platforms and caption, then **Schedule Content**. It moves
  to **Scheduled** and shows on the calendar. Scheduling counts as its approval. It can be dragged to another day,
  or moved back to **Ready to schedule**.

Wayne gets an in-app notification (the bell in the Command Centre header, and the count on the Schedule tab) as soon
as a video is submitted; the editor gets one when it's scheduled. Screens refresh by themselves.

## How the upload works

1. The editor picks a file. The app's server (`src/lib/marketing/drive.functions.ts`) checks they're a video editor
   or Marketing manager, then asks the n8n workflow to open a **resumable upload** in the Marketing folder, using
   n8n's own Google Drive login.
2. n8n answers with Google's upload address. The browser sends the file **straight to Google Drive** in 8 MB
   chunks, with a progress bar, cancel and replace; a dropped connection carries on where it stopped. The video never
   passes through Vercel, n8n or Supabase.
3. The app keeps only the file's Drive details (`driveFileId`, `driveWebViewLink`, `thumbnailLink`, `fileName`,
   `mimeType`, `fileSize`), who uploaded it and when.
4. A replaced (or abandoned) upload is moved to the Drive bin by n8n. Closing the drawer mid-upload asks first.

## Setting it up

1. **Database:** run `db/migrations/20261219_01_marketing_video_intake.sql` in Supabase → SQL Editor (after the
   Marketing migration `20261218_01_marketing_calendar.sql`). Safe to run again.
2. **Access:** Command Centre › Marketing › **Access**: set Jeffrey and Ryly to **Video editor** and Wayne to
   **Scheduler**. (Command Centre admins can do both.)
3. **Google Drive:** a folder for incoming videos, ideally in a **Shared Drive** (so the files belong to the team,
   not to whoever's Google account n8n uses). Note its folder id (the last part of its address).
   Changes to Google Workspace settings need Dale's OK.
4. **n8n:** import `docs/n8n/n8n-marketing-drive-upload.json` (no credentials inside), then:
   - **From the Command Centre** (Webhook): a Header Auth credential named `x-webhook-secret` with a long random
     value (the webhook secret).
   - **Start the Google Drive upload** and **Move the file to the bin**: a *Google Drive OAuth2* credential for an
     account that can add files to the folder.
   - Put the folder id in **Start the Google Drive upload** (replace `PUT_THE_DRIVE_FOLDER_ID_HERE`), or set
     `MARKETING_DRIVE_FOLDER_ID` in Vercel instead.
   - Optional: replace **Email or Slack the schedulers** with a Gmail or Slack node. It receives the title, content
     type, editor, the Drive link, `link` (opens the item in the Command Centre) and `to` (the schedulers' emails).
   - Activate the workflow and copy the webhook's **Production URL**.
5. **Vercel:** Project → Settings → Environment Variables, for Production:
   - `N8N_MARKETING_DRIVE_URL` = the Production URL
   - `N8N_MARKETING_DRIVE_SECRET` = the same webhook secret (mark it Sensitive)
   - `MARKETING_DRIVE_FOLDER_ID` = the folder id (optional, if it isn't set in n8n)

   Then redeploy so the app picks them up. Never paste the secret in a chat or commit it.
6. **Test:** as a video editor, upload a short video and submit it. It should land in the Drive folder, show in
   Wayne's queue and ring his bell. If the upload fails, the drawer says why (for example "n8n answered 403: the
   secret doesn't match").

Save the n8n workflow in `bb-hub/brands/business-blueprint/automations/n8n/` as well (workspace rule).

## Notes

- **Previews and thumbnails** come from Google Drive: they show for people signed in to Google with access to the
  folder. Video thumbnails appear a few minutes after upload, once Google has processed the video.
- **Live updates** use Supabase Realtime (the migration turns it on for Marketing). If it's unavailable, the queue
  and the bell still refresh every 30 seconds.
- Uploads are limited to video and image files.
