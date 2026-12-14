-- A-Team 2027: add the "waits for" links the older app version left out.
--
-- For when the rebuild (20261218_1) ran before the new code was live. The older code dropped a link
-- when a step waits for a per-session step in ANOTHER stage, e.g.:
--   * January's (and every month's) reminder task waits for every session's "Set up the A-Team event in Ontraport";
--   * each session's "Save the recording…" / "Follow up support requests…" waits for that session's "Session support".
-- The links are read from the A-Team workflow itself. Only open tasks (not done, not removed) get them;
-- the database then re-checks which tasks are waiting. Adds nothing new beyond what the workflow says.
-- Safe to run again (existing links are skipped). Returns the links added (0 rows on a re-run).

WITH stages AS (
  SELECT st->>'scope' AS scope, st->'steps' AS steps
  FROM cc_settings, jsonb_array_elements(value->'WF'->'ateam'->'stages') st
  WHERE key = 'eventref'
), steps AS (
  SELECT s->>'id' AS id, scope, s->'after' AS after
  FROM stages, jsonb_array_elements(steps) s
), cross_links AS (      -- step waits for a per-session step in another stage
  SELECT a.id AS step, a.scope AS step_scope, dep AS needs
  FROM steps a, jsonb_array_elements_text(coalesce(a.after, '[]')) dep
  JOIN steps b ON b.id = dep AND b.scope = 'session'
), tasks AS (
  SELECT t.id, t.project_id, t.status, t.removed,
         substring(t.id FROM length(t.project_id) + 2) AS rest
  FROM cc_tasks t
  WHERE t.project_id LIKE 'wf-ateam-month-2027-%'
), wanted AS (
  SELECT t.id AS task_id, d.id AS depends_on
  FROM cross_links l
  JOIN tasks t ON NOT t.removed AND t.status <> 'done'
    AND (t.rest = l.step OR t.rest LIKE l.step || '-____-__-__')
  JOIN tasks d ON d.project_id = t.project_id AND NOT d.removed
    AND d.rest LIKE l.needs || '-____-__-__'
    -- per-session step: the same session's task; once-a-month step: every session's task
    AND (l.step_scope <> 'session' OR right(d.rest, 10) = right(t.rest, 10))
)
INSERT INTO cc_task_deps (task_id, depends_on)
SELECT task_id, depends_on FROM wanted
ON CONFLICT (task_id, depends_on) DO NOTHING
RETURNING task_id, depends_on;
