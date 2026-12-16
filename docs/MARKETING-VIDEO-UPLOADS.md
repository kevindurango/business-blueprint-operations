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

Editors also see the **Calendar** (view only), so they know what's going out and when.

## Sending a video back (Request Changes)

- On a queue card, or in the schedule drawer, the scheduler clicks **Request Changes**: change notes (required), who
  it goes back to (the editor who uploaded it by default), a revision due date (two working days by default) and a
  priority tag (**Minor tweak**, **Re-edit**, **Audio/Captions**, **Urgent**). A scheduled video comes off the
  calendar.
- The editor gets a notification and a **Revise content: …** task in their Command Centre work, due on that date. Their
  **Revisions Needed** tab (with a count) shows the feedback; **Upload v2 →** opens the upload drawer for the new
  file. Sending it puts it straight back in the scheduler's queue, marked **Revised v2**, and the task is done.
- The earlier version stays in Google Drive; its link is kept in the content's history. Schedulers and managers see
  every video that's waiting on changes in **Revisions Needed** too.
- Queue cards show a preview picture and the video's length. Both are read from the file in the editor's browser
  before it uploads; the picture is a small JPEG (about 10 KB) kept in the database, not the video.

## Content types and Drive subfolders

Creators pick one of: **Carousel, Photos, Graphics, Graphic Quote, Quote Reel, Short Reel, Long Form Reel, Article
Blog**. They can upload videos, photos and graphics, PDFs, Word documents or a ZIP (for example a carousel's slides).

The file uploads into the Marketing folder, and when it's submitted n8n moves it into the subfolder with its type's
name, creating the subfolder the first time. If the scheduler changes the type, the file moves to the new type's
subfolder. You can create the eight subfolders yourself in advance (use exactly these names) and n8n will use them.
If filing ever fails, the file simply stays in the Marketing folder.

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

1. **Database:** run `db/migrations/20261219_01_marketing_video_intake.sql`, then
   `db/migrations/20261219_02_marketing_revisions.sql`, in Supabase → SQL Editor (after the Marketing migration
   `20261218_01_marketing_calendar.sql`). Both are safe to run again.
2. **Access:** Command Centre › Marketing › **Access**: set Jeffrey and Ryly to **Video editor** and Wayne to
   **Scheduler**. (Command Centre admins can do both.)
3. **Google Drive folder** (changes to Google Workspace settings need Dale's OK):
   - Make a folder for incoming videos, ideally in a **Shared Drive** (so the files belong to the team, not to the
     Google account n8n signs in with), e.g. *Marketing › Video uploads*.
   - The Google account you'll connect in n8n needs **Contributor** (or Content manager) access to it.
   - Open the folder and copy its id: the last part of the address, after `/folders/`.
4. **n8n: import the workflow.** Workflows › **Import from File** › `docs/n8n/n8n-marketing-drive-upload.json`. It
   has no credentials in it. Then:
   1. **Settings** node: replace `PUT_THE_DRIVE_FOLDER_ID_HERE` with the folder id.
   2. **From the Command Centre** (Webhook) › Credential for Header Auth › *Create new*: **Name**
      `x-webhook-secret`, **Value** a long random secret (e.g. from a password manager's generator; 32+
      characters). Keep a copy for Vercel.
   3. **Start the Google Drive upload**, **Look up the file** and **Move the file to the bin**: Credential ›
      *Create new* › **Google Drive OAuth2 API** › Sign in with Google (the account with access to the folder).
      Select that same credential in all three.
   4. Optional: replace **Email or Slack the schedulers** with a Gmail or Slack node. The request has `title`,
      `contentType`, `editor`, `driveLink`, `link` (opens the item in the Command Centre) and `to` (the schedulers'
      emails). The in-app bell works without it.
   5. **Save**, then switch the workflow to **Active**. Open the Webhook node and copy the **Production URL**
      (it ends in `/webhook/bb-marketing-drive`; not the Test URL).
5. **Vercel:** Project › Settings › Environment Variables, for **Production**:
   - `N8N_MARKETING_DRIVE_URL` = the Production URL
   - `N8N_MARKETING_DRIVE_SECRET` = the same secret as the Header Auth value (mark it **Sensitive**)
   - `MARKETING_DRIVE_FOLDER_ID` is optional: leave it out and the folder in the n8n **Settings** node is used.

   Then **Redeploy** (Deployments › latest › Redeploy) so the app picks them up. Never paste the secret in a chat,
   an email or a commit.
6. **Test:** sign in as a video editor, **+ New content**, upload a short video and submit it. It should appear in
   the Drive folder, show in Wayne's queue and ring his bell. If something's wrong the drawer says why:
   - *Uploads aren't connected yet*: `N8N_MARKETING_DRIVE_URL` is missing, or the app wasn't redeployed.
   - *n8n answered 403/401*: the secret in Vercel doesn't match the Header Auth value.
   - *n8n answered 404*: the workflow isn't Active, or the Test URL was used instead of the Production URL.
   - *Google Drive: The resource you are requesting could not be found*: the folder id is wrong, or the Google
     account in n8n can't add files to that folder.

Also save the workflow in bb-hub at `brands/business-blueprint/automations/n8n/n8n-marketing-drive-upload.json`
(workspace rule).

### What the n8n workflow does

| Request from the app | What n8n does |
|---|---|
| `start` | Opens a resumable upload in the folder and sends back Google's upload address (the browser uploads to it). |
| `file` | After a creator submits, moves the file into the subfolder named after its content type (e.g. *Short Reel*), making that subfolder the first time. |
| `discard` | Moves an upload that wasn't used to the Drive bin, **only if it's in the Marketing folder**. |
| `notify` | Optional email or Slack alert to the schedulers. |
| anything else | Answers "Unknown action" (400). |

## Notes

- **Previews and thumbnails** come from Google Drive: they show for people signed in to Google with access to the
  folder. Video thumbnails appear a few minutes after upload, once Google has processed the video.
- **Live updates** use Supabase Realtime (the migration turns it on for Marketing). If it's unavailable, the queue
  and the bell still refresh every 30 seconds.
- Uploads are limited to video and image files.
