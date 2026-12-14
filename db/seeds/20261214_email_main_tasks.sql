-- Email work in every workflow becomes one main task for Kevin with steps:
--   * copy (writing the emails)            → Lyn     (member-comms; not for the NZ Sales Tour)
--   * graphics (email banners)             → Albert  (graphic-designer)
--   * set up / test / schedule / send      → Kevin   (crm-automations)
-- A main task is done by itself once all its steps are done. Existing copy, banner and send steps are grouped
-- under the main task (not duplicated); a missing copy, graphics or Ontraport step is added.
-- Not changed: transactional or personal emails (Balesin invoice emails, speaker emails, support inbox
-- monitoring) and the promo SMS.
-- Only new projects get this: projects already approved from a workflow are never changed.
-- Every changed workflow gets a new revision and a history entry, so it can be restored from the Workflows page.
-- Safe to re-run: steps that exist are not added again.
-- Needs the app version with main tasks in workflows (WfStep.parent).

BEGIN;

-- Working objects live in their own schema for the length of this script (dropped at the end), so it also runs
-- in the Supabase SQL editor, which doesn't keep temporary tables between statements.
DROP SCHEMA IF EXISTS cc_email_seed CASCADE;
CREATE SCHEMA cc_email_seed;
CREATE TABLE cc_email_seed.wfx AS
SELECT w.key AS id, w.value AS prev, w.value AS cur, public.cc_workflow_roles(w.key) AS roles_before
FROM public.cc_settings s, jsonb_each(s.value->'WF') w
WHERE s.key = 'eventref';

-- Where a step is: [stage index, step index] (null when missing).
CREATE OR REPLACE FUNCTION cc_email_seed.pos(p_wf text, p_step text) RETURNS int[] LANGUAGE sql AS $$
  SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int]
  FROM cc_email_seed.wfx, jsonb_array_elements(cur->'stages') WITH ORDINALITY st(v, i),
       jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j)
  WHERE wfx.id = p_wf AND sp.v->>'id' = p_step LIMIT 1;
$$;

-- Add a step to a stage (before another step of that stage, else at the end), unless a step with its id exists.
CREATE OR REPLACE FUNCTION cc_email_seed.add(p_wf text, p_stage int, p_step jsonb, p_before text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE steps jsonb; b int[]; at int;
BEGIN
  IF cc_email_seed.pos(p_wf, p_step->>'id') IS NOT NULL THEN RETURN; END IF;
  SELECT cur->'stages'->p_stage->'steps' INTO steps FROM cc_email_seed.wfx WHERE id = p_wf;
  IF steps IS NULL THEN RETURN; END IF;
  b := cc_email_seed.pos(p_wf, p_before);
  at := CASE WHEN b IS NOT NULL AND b[1] = p_stage THEN b[2] ELSE jsonb_array_length(steps) END;
  SELECT coalesce(jsonb_agg(v ORDER BY o), '[]') INTO steps FROM (
    SELECT v, (i - 1)::numeric AS o FROM jsonb_array_elements(steps) WITH ORDINALITY e(v, i)
    UNION ALL SELECT p_step, at - 0.5) x;
  UPDATE cc_email_seed.wfx SET cur = jsonb_set(cur, ARRAY['stages', p_stage::text, 'steps'], steps) WHERE id = p_wf;
END $$;

-- Set one field of a step (if the step exists).
CREATE OR REPLACE FUNCTION cc_email_seed.put(p_wf text, p_step text, p_key text, p_val jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p int[] := cc_email_seed.pos(p_wf, p_step);
BEGIN
  IF p IS NULL THEN RETURN; END IF;
  UPDATE cc_email_seed.wfx SET cur = jsonb_set(cur, ARRAY['stages', p[1]::text, 'steps', p[2]::text, p_key], p_val) WHERE id = p_wf;
END $$;

-- Make a step a subtask of a main step (both must exist).
CREATE OR REPLACE FUNCTION cc_email_seed.under(p_wf text, p_main text, p_steps text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  IF cc_email_seed.pos(p_wf, p_main) IS NULL THEN RETURN; END IF;
  FOREACH s IN ARRAY p_steps LOOP PERFORM cc_email_seed.put(p_wf, s, 'parent', to_jsonb(p_main)); END LOOP;
END $$;

-- A step also waits for another (both must exist).
CREATE OR REPLACE FUNCTION cc_email_seed.wait(p_wf text, p_step text, p_dep text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p int[] := cc_email_seed.pos(p_wf, p_step); cur_after jsonb;
BEGIN
  IF p IS NULL OR cc_email_seed.pos(p_wf, p_dep) IS NULL THEN RETURN; END IF;
  SELECT coalesce(cur->'stages'->p[1]->'steps'->p[2]->'after', '[]') INTO cur_after FROM cc_email_seed.wfx WHERE id = p_wf;
  IF cur_after ? p_dep THEN RETURN; END IF;
  PERFORM cc_email_seed.put(p_wf, p_step, 'after', cur_after || to_jsonb(p_dep));
END $$;

-- Role of a step (if the step exists).
CREATE OR REPLACE FUNCTION cc_email_seed.role(p_wf text, p_steps text[], p_role text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY p_steps LOOP
    IF cc_email_seed.pos(p_wf, s) IS NOT NULL AND EXISTS (SELECT 1 FROM public.cc_roles WHERE id = p_role) THEN
      INSERT INTO public.cc_step_roles (workflow, step_id, role_id) VALUES (p_wf, s, p_role)
      ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
    END IF;
  END LOOP;
END $$;

-- Remove steps (and anything waiting for them, and their roles).
CREATE OR REPLACE FUNCTION cc_email_seed.drop(p_wf text, p_steps text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cc_email_seed.wfx SET cur = jsonb_set(cur, '{stages}', (
    SELECT coalesce(jsonb_agg(jsonb_set(st.v, '{steps}', (
      SELECT coalesce(jsonb_agg(CASE WHEN sp.v ? 'after'
                 THEN jsonb_set(sp.v, '{after}', coalesce((SELECT jsonb_agg(a) FROM jsonb_array_elements_text(sp.v->'after') a
                                                            WHERE a <> ALL (p_steps)), '[]'))
                 ELSE sp.v END ORDER BY sp.j), '[]')
      FROM jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE NOT (sp.v->>'id' = ANY (p_steps))))
      ORDER BY st.i), '[]')
    FROM jsonb_array_elements(cur->'stages') WITH ORDINALITY st(v, i)))
  WHERE id = p_wf AND EXISTS (SELECT 1 FROM unnest(p_steps) x WHERE cc_email_seed.pos(p_wf, x) IS NOT NULL);
  DELETE FROM public.cc_step_roles WHERE workflow = p_wf AND step_id = ANY (p_steps);
END $$;

CREATE OR REPLACE FUNCTION cc_email_seed.main(p_title text, p_when jsonb, p_id text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('id', p_id, 't', p_title, 'c', 'EML', 'when', p_when, 'owner', 'CRM Coordinator',
    'desc', 'Main task for this event''s emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, '
         || 'tests and schedules them in Ontraport. It is done by itself once all its steps are done.');
$$;

DO $$
DECLARE r record; d int; pre text;
BEGIN
  -- Deep Dive, Online Round Table Day, Wealth Building Summit (and any copy of them):
  -- "Graphic assets (… email banners …)" (Albert) + "Email copies: …" (Lyn) + a new Ontraport step (Kevin).
  FOR r IN
    SELECT w.id, c.v->>'id' AS copy_id, (c.v->'when'->>'d')::int AS days, g.v->>'id' AS gfx_id
    FROM cc_email_seed.wfx w
    CROSS JOIN LATERAL (SELECT sp.v FROM jsonb_array_elements(w.cur->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
                        WHERE sp.v->>'t' LIKE 'Email copies:%' AND sp.v->'when'->>'k' = 'before' LIMIT 1) c
    LEFT JOIN LATERAL (SELECT sp.v FROM jsonb_array_elements(w.cur->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
                       WHERE sp.v->>'t' ILIKE 'Graphic assets%email banners%' LIMIT 1) g ON true
  LOOP
    pre := regexp_replace(r.copy_id, '[0-9]+$', '');
    d := greatest(r.days - 7, 1);
    PERFORM cc_email_seed.add(r.id, (cc_email_seed.pos(r.id, r.copy_id))[1],
      cc_email_seed.main('Emails: promotional/newsletter, confirmation and reminder emails',
                   jsonb_build_object('k', 'before', 'd', d), pre || 'EM'), coalesce(r.gfx_id, r.copy_id));
    PERFORM cc_email_seed.add(r.id, (cc_email_seed.pos(r.id, r.copy_id))[1], jsonb_build_object(
      'id', pre || 'EM1', 't', 'Set up, test and schedule the emails in Ontraport', 'c', 'EML',
      'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator',
      'desc', 'Build the promotional/newsletter, confirmation and reminder emails in Ontraport with the approved copy and banners, send a test, then schedule them.'));
    PERFORM cc_email_seed.under(r.id, pre || 'EM', ARRAY[r.gfx_id, r.copy_id, pre || 'EM1']);
    PERFORM cc_email_seed.wait(r.id, pre || 'EM1', r.copy_id);
    PERFORM cc_email_seed.wait(r.id, pre || 'EM1', r.gfx_id);
    PERFORM cc_email_seed.role(r.id, ARRAY[pre || 'EM', pre || 'EM1'], 'crm-automations');
    PERFORM cc_email_seed.role(r.id, ARRAY[r.copy_id], 'member-comms');
    PERFORM cc_email_seed.role(r.id, ARRAY[r.gfx_id], 'graphic-designer');
  END LOOP;
END $$;

-- Workshop Wednesday (monthly): newsletter copy WM03 (Lyn) + email banners WM05 (Albert) + Ontraport (Kevin).
SELECT cc_email_seed.add('ww', 0, cc_email_seed.main('Emails: this month''s newsletter email', '{"k":"first","d":7}', 'WMEM'), 'WM03');
SELECT cc_email_seed.add('ww', 0, '{"id":"WMEM1","t":"Set up, test and schedule the newsletter email in Ontraport","c":"EML","when":{"k":"first","d":7},"owner":"CRM Coordinator","desc":"Build the newsletter email in Ontraport with Lyn''s copy and Albert''s banner, send a test, then schedule it."}');
SELECT cc_email_seed.under('ww', 'WMEM', ARRAY['WM03', 'WM05', 'WMEM1']);
SELECT cc_email_seed.wait('ww', 'WMEM1', 'WM03'), cc_email_seed.wait('ww', 'WMEM1', 'WM05');
SELECT cc_email_seed.role('ww', ARRAY['WMEM', 'WMEM1'], 'crm-automations'),
       cc_email_seed.role('ww', ARRAY['WM03'], 'member-comms'), cc_email_seed.role('ww', ARRAY['WM05'], 'graphic-designer');

-- Weekly Live Events (monthly): new reminder copy (Lyn) + event graphics WL05 (Albert)
-- + reminder set-up WL04 and the per-session sends WL09 (Kevin).
SELECT cc_email_seed.add('wle', 1, cc_email_seed.main('Emails: this month''s live event reminder emails', '{"k":"first","d":14}', 'WLEM'), 'WL04');
SELECT cc_email_seed.add('wle', 1, '{"id":"WLEM1","t":"Write the reminder email copy for this month''s live events","c":"EML","when":{"k":"first","d":21},"owner":"Member Comms","desc":"Copy for the automated reminder emails (topics, dates, times; the Zoom links are added in Ontraport)."}', 'WL04');
SELECT cc_email_seed.under('wle', 'WLEM', ARRAY['WLEM1', 'WL05', 'WL04', 'WL09']);
SELECT cc_email_seed.wait('wle', 'WL04', 'WLEM1'), cc_email_seed.wait('wle', 'WL04', 'WL05');
SELECT cc_email_seed.role('wle', ARRAY['WLEM', 'WL04', 'WL09'], 'crm-automations'),
       cc_email_seed.role('wle', ARRAY['WLEM1'], 'member-comms'), cc_email_seed.role('wle', ARRAY['WL05'], 'graphic-designer');

-- Conference and International Conference: banner C08 (Albert); sequences C10–C12, promo copy C13 and the
-- sneak peek C30 (Lyn); a new Ontraport set-up step and the promo sends C18–C23 (Kevin).
DO $$
DECLARE w text;
BEGIN
  FOREACH w IN ARRAY ARRAY['conf', 'intlconf'] LOOP
    PERFORM cc_email_seed.add(w, (cc_email_seed.pos(w, 'C18'))[1],
      cc_email_seed.main('Emails: conference email campaign (sequences and promo sends)', '{"k":"day"}', 'CEM'), 'C18');
    PERFORM cc_email_seed.add(w, (cc_email_seed.pos(w, 'C12'))[1], jsonb_build_object(
      'id', 'CEM1', 't', 'Set up and test the confirmation, reminder and promo email sequences in Ontraport', 'c', 'EML',
      'when', '{"k":"before","d":80}'::jsonb, 'owner', 'CRM Coordinator',
      'desc', 'Build the sequences with the approved copy and banner, send tests, then schedule them.'));
    PERFORM cc_email_seed.under(w, 'CEM', ARRAY['C08', 'C10', 'C11', 'C12', 'C13', 'C30', 'CEM1',
                                          'C18', 'C19', 'C20', 'C21', 'C22', 'C23']);
    PERFORM cc_email_seed.wait(w, 'CEM1', x) FROM unnest(ARRAY['C08', 'C10', 'C11', 'C12']) x;
    PERFORM cc_email_seed.role(w, ARRAY['CEM', 'CEM1', 'C18', 'C19', 'C20', 'C21', 'C22', 'C23'], 'crm-automations');
    PERFORM cc_email_seed.role(w, ARRAY['C10', 'C11', 'C12', 'C13', 'C30'], 'member-comms');
    PERFORM cc_email_seed.role(w, ARRAY['C08'], 'graphic-designer');
  END LOOP;
END $$;

-- Masters Retreat: banner MR03 (Albert), email draft MR05 (Lyn), Ontraport set-up MR07 and scheduling MR11 (Kevin).
SELECT cc_email_seed.add('masters', 1, cc_email_seed.main('Emails: Masters Retreat invitation emails', '{"k":"before","d":60}', 'MREM'), 'MR07');
SELECT cc_email_seed.under('masters', 'MREM', ARRAY['MR03', 'MR05', 'MR07', 'MR11']);
SELECT cc_email_seed.role('masters', ARRAY['MREM', 'MR07', 'MR11'], 'crm-automations'),
       cc_email_seed.role('masters', ARRAY['MR05'], 'member-comms'), cc_email_seed.role('masters', ARRAY['MR03'], 'graphic-designer');

-- NZ Sales Tour (no copy step: the NZ email copy isn't Lyn's): promo emails (a new banner step, then NZT14 in
-- Ontraport) and, per city, the thank-you emails (a new banner step, then NZTP5).
SELECT cc_email_seed.drop('nztour', ARRAY['NZTEM1', 'NZTPE1']);  -- copy steps from an earlier version of this file
SELECT cc_email_seed.add('nztour', 0, cc_email_seed.main('Emails: NZ tour promo emails', '{"k":"first","d":49}', 'NZTEM'), 'NZT14');
SELECT cc_email_seed.add('nztour', 0, '{"id":"NZTEM2","t":"Create the NZ tour promo email banners","c":"GFX","when":{"k":"first","d":56},"owner":"Graphics Designer"}', 'NZT14');
SELECT cc_email_seed.under('nztour', 'NZTEM', ARRAY['NZTEM2', 'NZT14']);
SELECT cc_email_seed.wait('nztour', 'NZT14', 'NZTEM2');
SELECT cc_email_seed.add('nztour', 1, cc_email_seed.main('Emails: thank-you emails for this city', '{"k":"after","d":1}', 'NZTPEM'), 'NZTP5');
SELECT cc_email_seed.add('nztour', 1, '{"id":"NZTPE2","t":"Create the thank-you email banner","c":"GFX","when":{"k":"before","d":3},"owner":"Graphics Designer"}', 'NZTP5');
SELECT cc_email_seed.under('nztour', 'NZTPEM', ARRAY['NZTPE2', 'NZTP5']);
SELECT cc_email_seed.wait('nztour', 'NZTP5', 'NZTPE2');
SELECT cc_email_seed.role('nztour', ARRAY['NZTEM', 'NZT14', 'NZTPEM', 'NZTP5'], 'crm-automations'),
       cc_email_seed.role('nztour', ARRAY['NZTEM2', 'NZTPE2'], 'graphic-designer');

-- A-Team (monthly): new reminder copy (Lyn) and banner design (Albert); banner update AT02 and the reminders AT04 (Kevin).
SELECT cc_email_seed.add('ateam', 0, cc_email_seed.main('Emails: this month''s A-Team emails', '{"k":"first","d":7}', 'ATEM'), 'AT02');
SELECT cc_email_seed.add('ateam', 0, '{"id":"ATEM1","t":"Write this month''s A-Team reminder email copy (3-day and 24-hour)","c":"EML","when":{"k":"first","d":21},"owner":"Member Comms"}', 'AT02');
SELECT cc_email_seed.add('ateam', 0, '{"id":"ATEM2","t":"Provide this month''s A-Team email banner (season''s approved design)","c":"GFX","when":{"k":"first","d":21},"owner":"Graphics Designer"}', 'AT02');
SELECT cc_email_seed.under('ateam', 'ATEM', ARRAY['ATEM1', 'ATEM2', 'AT02', 'AT04']);
SELECT cc_email_seed.wait('ateam', 'AT02', 'ATEM2'), cc_email_seed.wait('ateam', 'AT04', 'ATEM1');
SELECT cc_email_seed.role('ateam', ARRAY['ATEM', 'AT02', 'AT04'], 'crm-automations'),
       cc_email_seed.role('ateam', ARRAY['ATEM1'], 'member-comms'), cc_email_seed.role('ateam', ARRAY['ATEM2'], 'graphic-designer');

-- Save the changed workflows (new revision + history, as the Workflows page does).
UPDATE public.cc_settings s
SET value = jsonb_set(s.value, '{WF}', s.value->'WF' || ch.wf), updated_at = now()
FROM (SELECT jsonb_object_agg(id, (cur - 'rev') || jsonb_build_object('rev', coalesce((prev->>'rev')::int, 0) + 1)) AS wf
      FROM cc_email_seed.wfx WHERE cur IS DISTINCT FROM prev) ch
WHERE s.key = 'eventref' AND ch.wf IS NOT NULL;

INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
SELECT w.id, 'save', 'Email steps grouped under one main email task (Kevin), with copy (Lyn) and graphics (Albert) steps',
       w.prev, (w.cur - 'rev') || jsonb_build_object('rev', coalesce((w.prev->>'rev')::int, 0) + 1),
       'Command Centre', w.roles_before, public.cc_workflow_roles(w.id)
FROM cc_email_seed.wfx w WHERE w.cur IS DISTINCT FROM w.prev;

-- What changed: workflow → main tasks and their steps.
SELECT w.id AS workflow, sp.v->>'parent' AS main_task, string_agg(sp.v->>'id', ', ') AS steps
FROM cc_email_seed.wfx w, jsonb_array_elements(w.cur->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
WHERE sp.v ? 'parent' GROUP BY 1, 2 ORDER BY 1, 2;

DROP SCHEMA cc_email_seed CASCADE;

COMMIT;
