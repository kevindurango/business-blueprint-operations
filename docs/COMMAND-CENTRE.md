---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-02
---

# Command Centre

The Command Centre (projects, milestones, team worklists) lives at `/command` in the calendar app and uses the
calendar's Supabase database. It's a rebuild of Monica's Claude artifact (version 13); the original's behaviour is
described in `business-blueprint-command-centre/docs/REBUILD-SPEC.md`.

## Setting it up on a Supabase project

1. **Tables and access rules:** run `db/migrations/20261202_01_command_centre.sql` in Supabase → SQL Editor.
   (New projects get it automatically from `scripts/setup-database.sh`.)
2. **Existing data (optional):** generate the import from a Command Centre export and run it in the SQL Editor:
   ```bash
   python3 scripts/command-centre-import.py <export>/data > command-centre-import.sql
   ```
   The output includes restricted, management-only work. Never commit or share it. It's safe to re-run.
3. **Admins** are the calendar's admins (`user_roles.role = 'admin'`).
4. **Everyone else:** an admin opens Command Centre → **Team list** and sets each person's sign-in email. When that
   person signs in to the calendar with that email (confirmed), they get their worklist.

## Who can see and change what

| | Admin | Team member (email on the team list) | Anyone else |
|---|---|---|---|
| See | Everything, including restricted projects, internal notes, Future work | Their own work, the team's standard work, standard projects | Nothing |
| Change | Everything | Status, blocked reason and notes on their own tasks; tasks they add; today's focus | Nothing |

This is enforced by the database (row-level security and checked `cc_*` functions), not just the page.

## Differences from the Claude artifact

- **Sign-in:** people are linked by email on the Team list instead of the "pick your name, Monica approves" flow
  (which existed only because Claude accounts had no email). The Sign-ins tab is replaced by **Team list**, which can
  also add people and change roles. Admin rights come from the calendar's admin role.
- **Team members update tasks directly** (checked by the database) instead of through a private overlay that was merged
  in when the page loaded. Team members can edit or remove tasks they added at any time.
- **Restricted** is a flag on each project, milestone and task instead of separate storage.
- **Fixed quirks:** dates use Manila time throughout (work done before 8am Manila counts on the right day); "today"
  rolls over at midnight; "Done (14 days)" and "Done recently" really are the last 14 days; a chosen focus skips done
  and scheduled tasks; team members' notes and added tasks are recorded in the history.
- **Project Hub milestone starts** are kept as "planned start" and shown on the milestone, but don't schedule work,
  exactly as before. Copy one into **Work starts** to schedule that milestone's tasks.
- **Not rebuilt:** the meeting inbox (never shown in the original) and the "Shared components" reference tab.

## Events & workflows (stage 2)

- **Events come straight from the calendar:** built-in events plus those added in the app, without removed events,
  leave, travel, birthdays or public holidays. Each is matched to a Command Centre event type from its calendar
  category; multi-day events made of Masterclass / Business Blueprint days are in-person Conferences. Admins can
  override the type per event (stored in `cc_settings.eventtypes`).
- **Review → approve.** Opening an event generates its workflow; the admin can leave out steps, change owners and
  the activation lead straight away, and **Approve & create project** is the final confirmation (there's no separate
  draft step). The approval and the choices made are recorded in `cc_event_drafts` (status `approved`); choices
  from drafts saved before this change are used as the starting point. Approving creates `wf-<key>` project,
  `wf-<key>-m<n>` stage milestones and `wf-<key>-<step>` tasks, so a retried approval never duplicates anything. Each
  task keeps its date rule (`cc_tasks.due_rule`).
- **When a linked event moves** in the calendar, Home and the project show "Event changes to review".
  **Apply the new dates** recalculates open tasks from their rule; done tasks and tasks with an agreed revised target
  are left alone. **Keep the current dates** just records the new event details. A removed event offers
  **Put the project on hold** or **Keep it active**; nothing is deleted. Workshop Wednesday month projects cover
  several sessions, so only their removal is reported.
- **2027 events typed into the original Command Centre** that aren't in the calendar yet are listed with
  **Add to calendar**, which adds them as calendar events visible in every view.
- **Weekdays only.** A step date (or a stage's activation date: work start minus the activation lead, 7 days by
  default) that falls on a Saturday or Sunday moves back to the Friday before. Steps on the event day itself ("on the
  day", 0 days before/after) keep the event's date. Public holidays aren't adjusted.
- **Approved leave.** If a task's assignee is on approved leave (from the team calendar, via `cc_approved_leave()`,
  admins only) on its due date, that task's deadline is brought forward to the last working day before the leave,
  with one extra working day of handover when that isn't already past (e.g. due Tue 16 Feb, on leave that day →
  Fri 12 Feb). The task keeps the rule's date as its original due, the milestone and event dates don't change, and the
  move is written to the task's history. Applied when approving and when an event move is recalculated; changing an
  owner in the review updates it. An event-day step can't move, so it's flagged to assign someone else. Leave is
  matched to people by the account's email, else by name (full, first, or a unique start such as "Bell" for Belle).
  Pending and declined leave is ignored.

## Roles and role-based delegation

- **Roles** (admin tab): each role's title, the person in it and an optional backup. Job descriptions are not stored
  here. Seeded from the compiled job descriptions (Dec 2026) with `db/seeds/20261203_roles.sql`.
- **Which role does each workflow step:** Events & workflows → Workflows, a role picker on every step. The seed has a
  first draft for all 84 steps, made from the job descriptions; review it there.
- **New events:** upcoming calendar events (next 180 days) with a workflow and no project yet appear on Team
  overview as **New events ready to approve**, with every step already assigned to the person in its role (or the
  backup). **Approve** creates the project in one click; **Review first** opens the full preview, where any step can be
  reassigned or left out. Nothing reaches the team until an admin approves.
- A step whose role is empty, out of use or has no one in it stays unassigned and shows under "Tasks without an owner".
- Projects approved before roles existed keep their owners; roles apply to new approvals only.

## Steps: a task broken into sequential steps

Migration `db/migrations/20261206_01_cc_task_steps.sql`. Existing tasks have no steps and work exactly as before.

- **Admin:** open any task → **Break into steps**. Each step has a title, details, owner, due date, the evidence
  needed to finish (none, a link, a note, or either) and which steps it waits for (by default the step before).
  Steps can be added, moved up or down (steps that simply followed the step before keep doing so), and removed
  (kept in Removed tasks with their history; steps that waited for it then wait for what it waited for). Owners,
  revised targets and the rest are changed on the step itself, as on any task.
- **Each step is an ordinary task** in the same project and milestone (`cc_tasks.parent_id`, `step_order`), so it
  shows in its owner's My work with the usual notes and history. The **main task** is a container: admins see it in
  the project and under **Tasks with steps** on Home; the team never sees it, and it isn't counted in
  workloads. It moves to In progress when work on a step starts and to Done when every step is done.
- **Locks:** a step is locked while any step it waits for (`cc_task_deps`) isn't done. Locked steps appear greyed
  out in My work with "Waiting for <name>: <step>". The team can't start, block or complete them (checked in the
  database). When the last prerequisite is completed the step becomes active automatically (`activated_at`). An
  admin can change a locked step's status; it's recorded as an admin override.
- **Evidence** (`cc_task_evidence`: links, notes or files): if a step needs it, it can't be marked done until it's
  added (admins can override, recorded). A file counts as a link. Evidence is visible to admins, the step's owner and
  the owners of the steps that wait for it, where it shows as "From the previous step".
- **Dates and delays:** original due dates never move, and a step past its due date shows as overdue even while it's
  locked. Each step records when it became active, when work started (first set to In progress) and when it was
  completed. The admin view shows, per step: on time or how many days late, how much of that came from waiting for
  the previous step and how much was its own, and when it became available against the plan (the due date of the
  step it waited for). **Delay caused by** names the first step that was late on its own account, its owner, by how
  much, and the later steps it held up.

## Gates and the NZ Sales Tour workflow

Migration `db/migrations/20261209_01_cc_gates.sql`; workflow `db/seeds/20261209_nz_tour_workflow.sql`.

- **Gates:** a prerequisite done by another team (e.g. the NZ team) that one of our tasks waits for. A gate has only
  a name and a status, Pending or Confirmed (`cc_gates`, linked to tasks in `cc_task_gates`). Gates are not tasks:
  they're never in task lists, assignments, due dates, overdue alerts, workload or progress counts.
- A task behind a pending gate is **locked**: greyed out, "Waiting for confirmation: <gate>", and the team can't
  start or complete it (checked in the database; admins can override, recorded). An **admin or the project's lead**
  (the event owner) confirms the gate when the other team says it's done, from the locked task, the project's
  "Confirmations from other teams" panel, or (for the lead) Team view → Projects. The task unlocks at once; it can be
  set back to pending with Undo. Every change is in the task and project history.
- **NZ Sales Tour:** in-person NZ sales events in the calendar (category NZ Events, not "Online") are the "NZ Sales
  Tour" event type. Days within 10 days of each other form one tour project (e.g. 18 Feb – 4 Mar 2027). From the
  Sales Tour flowchart, only **BBAU team** steps are tasks:
  - Pre-tour: Campaign setup (10 weeks before; gate: NZ shares event details, step 4) → Landing page live, test
    registration & UTM links, notify BBNZ (9 weeks) → Load promo emails in Ontraport (7 weeks; gate: marketing
    company's promo content, step 10).
  - After each event day: Attendee gift sent by automation (day after) → Thank-you emails & Ontraport CRM tags.
  NZ-side steps (Josh, Dean, the marketing company, Candice, the tour team) aren't tasks. Assign the BBAU team's
  role to these steps under Events & workflows → Workflows so they're assigned on approval.

## Editing workflows in the app

Events & workflows › **Workflows** (admins). Pick a workflow on the left, change it, then **Save workflow**.

- **Steps:** title, timing (days before / on the day / days after / before the first session / 1st of the month /
  26th of the month before / Q4 of the year before / a date an admin sets), role, details, the step it waits for,
  and a gate it waits for. Reorder or remove steps and stages; add new ones.
- **How events become projects:** one per event, one per month, or one per tour.
- **Used by these event types:** link or unlink event types (takes effect straight away).
- **New workflow:** blank, or a copy of an existing one (its roles are copied too).
- **Remove:** only when no event type uses it.
- **Change history:** every save, link, restore and removal, with who and when. "Restore the version before this"
  puts back the steps and the roles from before that change.

Safety:
- Only admins can change workflows; the database checks it (`cc_save_workflow`, `cc_set_type_workflow`,
  `cc_restore_workflow`, `cc_delete_workflow` in `db/migrations/20261210_03_cc_workflow_editor.sql`).
- If someone else saved the same workflow while you were editing, your save is refused: reload and redo your change.
- Changes only apply to projects approved afterwards. Projects that already exist keep their tasks.
- Running one of the older workflow SQL files in `db/seeds/` again replaces that workflow with the file's version,
  undoing edits made in the app. Don't re-run them once you edit workflows in the app.

## Work & references (links, files and notes on any task)

Migration: `db/migrations/20261211_02_cc_task_work_refs.sql`.

- Every task's details have a **Work & references** box. The assignee (or an admin) can add a link (Google Doc,
  Canva, page), a file (up to 25 MB) and/or a note on what was done, while working on it or after it's done.
- Marking a task done shows "Done. Nice work." with an **Add a link, file or note** button when nothing is attached
  yet. It's optional, except on workflow steps that require evidence.
- Task rows show a paperclip with the number of references.
- Files are kept in the private Storage bucket `cc-task-files` (`<task id>/<random>-<file name>`) and open through
  a signed link that works for 5 minutes. Storage policies use the same rule as the references: admins, the
  assignee, and the owners of steps that wait for the task. Restricted tasks stay admins only.
- Whoever added a reference (while it's still their task) or an admin can remove it; its file is deleted too. Adding
  and removing are recorded in the task's activity.
