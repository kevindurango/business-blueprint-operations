---
brand: business-blueprint
type: guide
status: active
owner: Kevin
updated: 2026-12-10
---

# Business Blueprint Operations

Business Blueprint's internal operations app: the **BB Ops Calendar** (the wall planner for every event) and the
**Command Centre** (projects, workflows and each person's worklist), in one site.

- **Calendar** at `/`: the year planner and month view of all events, with Master, Operations, Members, Aus, NZ
  and Team views. Anyone can view it; signed-in editors change it.
- **Command Centre** at `/command`: projects, milestones and tasks; event workflows that turn a calendar event into a
  dated project; roles, repeating tasks and team worklists. Team members only.

Built with TanStack Start, React, TypeScript, Tailwind CSS and shadcn/ui, on **Supabase** (Postgres, sign-in, row-level
security) and deployed on **Vercel** from the `main` branch.

---

## What it does

### Calendar

- **Views:** Year (wall planner) and Month; an agenda list on phones. Master, Operations, Members, Aus and NZ show the
  same events filtered by each event's **Show in** setting; Team shows birthdays, leave and travel.
- **Event types and colours:** every programme has its colour (Workshop Wednesday, Deep Dive, conferences, NZ/AUS
  sales events, Emerging Leaders, A-Teams and more). The colour chips filter the view.
- **Repeats:** daily, weekly, biweekly, monthly (same weekday of the month) or annually, up to 60 dates.
- **Team calendar:** leave requests, approved by Monica or Joshua (in the app or by email through n8n, see
  `docs/LEAVE-EMAIL-APPROVAL.md`). Approved leave shows as a circle on the Master view.
- **Dale's and Dean's travel** shows as a black line on the Master view, **for admins only**: the database doesn't
  send it to anyone else.
- **Office closed / holiday break** shows as a dark grey lower half of each day.
- **Downloads:** PDF and Word.
- **Optional sidebar** (each person turns it on for themselves), shared with the Command Centre.

### Command Centre

- Admin pages are grouped into **Today** (Home, Future work), **Plan** (Projects, Events & workflows, Meetings,
  Repeating tasks) and **Team** (People, Workload & delegate, Team list, Roles). **Home** opens with a *Start here*
  checklist (tasks needing a look, events to approve, event changes, meeting tasks to review, heavy loads), and each
  page shows a one-time tip.
- **People, Projects** (list, board, timeline), **Future work**, **Workload & delegate**, and each
  person's **Team view** (today's focus, daily check-in, their tasks and their projects).
- **Events & workflows:** admins edit workflows in the app (steps, timings, roles, order, gates, which event types use
  them, with a change history). A calendar event of a type with a workflow can be reviewed and approved into a project with
  milestones and dated, assigned tasks. Due dates avoid weekends and the assignee's approved leave.
- **Work & references:** on any task, the assignee can attach a link, a file (private storage) or a note as a record of
  the work; marking a task done offers it. See `docs/COMMAND-CENTRE.md`.
- **Steps and gates:** tasks can unlock in order; gates are outside dependencies an admin confirms.
- **Roles:** each workflow step goes to a role, so work follows whoever holds the role.
- **Meetings:** admins upload a meeting transcript (team members can upload their own, with tasks only for themselves); an AI agent (n8n + OpenRouter) suggests follow-up tasks and who should do
  them; the admin reviews and creates them. See `docs/MEETING-TRANSCRIPTS.md`.
- **Repeating tasks** (Plan › Repeating tasks): daily, weekly, biweekly, monthly or annual tasks, e.g. the Weekly
  Newsletter and the Monthly Members Update, created ahead of each due date.
- **Search** (Ctrl+K), bulk actions, and the same brand look as the calendar.

Details: `docs/COMMAND-CENTRE.md`.

### Event workflows

| Workflow | Used by | Timings |
|---|---|---|
| Workshop Wednesday | Workshop Wednesday (one project a month) | yes |
| Deep Dive | Deep Dive | yes |
| Conference (in-person) | Masterclass + Business Blueprint + Round Table days | yes |
| International Conference | Int'l Conference / Balesin (Conference steps + Balesin travel and booking steps) | conference steps yes; travel steps set by an admin |
| NZ Sales Tour | in-person NZ sales events (days close together form one tour) | yes, with 2 NZ gates |
| Weekly Live Events | Marketing Monday, Fun with AI Friday (one project a month each) | yes |
| Dale Direct | Dale Direct (one project a month) | on the day |
| Masters Retreat | Masters Retreat | yes (venue: date set by an admin) |
| Wealth Building Summit | Wealth Building Summit | Deep Dive steps from 60 days out |
| Online Round Table Day | Online Round Table Day | Deep Dive steps from 30 days out |

Which event types still need a workflow is tracked in the Workflow Requests Tracker sheet.

---

## Who can do what

| | Signed out | Team member (confirmed `@businessblueprint.com` email) | Editor | Admin |
|---|---|---|---|---|
| See the calendar | yes | yes | yes | yes |
| Dale's / Dean's travel | no | no | no | yes |
| Add, edit or move events | no | no | yes | yes |
| Add own leave and travel | no | yes | yes | yes |
| Command Centre | no | own work, if on the Team list | own work, if on the Team list | everything |

- **Admins** have `user_roles.role = 'admin'`. Grant it with SQL in Supabase (there's no button), and only when asked.
- **Editors** have `user_roles.role = 'editor'`, given automatically to a short list of approved emails when they
  confirm their account (`grant_editor_for_approved_email()`).
- **Leave approvers** are set in the database function `leave_reviewer_emails()` (Monica and Joshua).
- **Sign-in** is email and password, with email confirmation. Signed-in people can change their password from the
  calendar footer or the sidebar.

Everything above is enforced by the database (row-level security and checked functions), not just the page.

---

## Project layout

```
src/routes/            pages: / (calendar), /command, /auth, /leave-review
src/components/        calendar UI (CalendarDashboard, dialogs, sidebar)
src/components/cc/     Command Centre UI
src/lib/               calendar logic (events and colours, views, repeats, year planner, exports)
src/lib/cc/            Command Centre logic (data, workflows, scheduling, repeating tasks)
supabase/migrations/   original database (from Lovable)
drizzle/migrations/    original database, continued
db/migrations/         changes since the move off Lovable, in name order
db/seeds/              data: 2027 calendar, roles, workflows, Emerging Leaders, A-Teams, repeating tasks
scripts/               setup-database.sh, command-centre-import.py
docs/                  COMMAND-CENTRE, DEPLOY-VERCEL, LEAVE-EMAIL-APPROVAL, MEETING-TRANSCRIPTS, n8n/
tests/                 unit tests (bun test) and access-rule checks (team-access.sql)
```

---

## Working on it

### Run it locally

You need Node.js and a Supabase project (or a local one with the Supabase CLI).

```bash
npm install
npm run dev
```

The app reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the environment (`.env`, never committed).

```bash
npm run lint      # eslint
bun test          # unit tests in tests/
npm run build     # production build
```

### Database changes

- A **new database**: `scripts/setup-database.sh` applies every migration in order (or `--print` to paste into the
  SQL Editor). See `docs/DEPLOY-VERCEL.md`.
- An **existing database**: run new files from `db/migrations/` (structure) and then `db/seeds/` (data) in
  Supabase → SQL Editor, in name order. Each file says what it does and is safe to re-run.
- Some seeds depend on others or on an app release: the file's header says so (for example, the A-Team seed needs the
  app version with the NZ A-Team colour).

### Deploying

Push or merge to `main` and Vercel deploys it. Check that the Production deployment shows the new commit, and promote
it if not. Database changes are separate: run the SQL files after the app is live.

### Conventions

- Branches: `business-blueprint/<short-description>`. Commits: `[business-blueprint] type: description`.
- Never commit passwords, keys, tokens or `.env` files, or Command Centre exports (they include restricted,
  management-only work).
- The repository is private; keep it that way.
