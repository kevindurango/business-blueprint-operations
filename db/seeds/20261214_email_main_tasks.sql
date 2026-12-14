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
-- One self-contained statement (no helper tables or functions), so it runs as-is in the Supabase SQL editor.
-- Safe to re-run: steps that exist are not added again.
-- Needs the app version with main tasks in workflows (WfStep.parent).

DO $seed$
DECLARE
  ops jsonb := $ops$[
  {"main_desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "before": "WM03", "step": {"id": "WMEM", "t": "Emails: this month's newsletter email", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "step": {"id": "WMEM1", "t": "Set up, test and schedule the newsletter email in Ontraport", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Build the newsletter email in Ontraport with Lyn's copy and Albert's banner, send a test, then schedule it."}},
  {"op": "under", "wf": "ww", "main": "WMEM", "steps": ["WM03", "WM05", "WMEM1"]},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM03"},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM05"},
  {"op": "role", "wf": "ww", "steps": ["WMEM", "WMEM1"], "role": "crm-automations"},
  {"op": "role", "wf": "ww", "steps": ["WM03"], "role": "member-comms"},
  {"op": "role", "wf": "ww", "steps": ["WM05"], "role": "graphic-designer"},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM", "t": "Emails: this month's live event reminder emails", "c": "EML", "when": {"k": "first", "d": 14}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM1", "t": "Write the reminder email copy for this month's live events", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms", "desc": "Copy for the automated reminder emails (topics, dates, times; the Zoom links are added in Ontraport)."}},
  {"op": "under", "wf": "wle", "main": "WLEM", "steps": ["WLEM1", "WL05", "WL04", "WL09"]},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WLEM1"},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WL05"},
  {"op": "role", "wf": "wle", "steps": ["WLEM", "WL04", "WL09"], "role": "crm-automations"},
  {"op": "role", "wf": "wle", "steps": ["WLEM1"], "role": "member-comms"},
  {"op": "role", "wf": "wle", "steps": ["WL05"], "role": "graphic-designer"},
  {"op": "add", "wf": "conf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "conf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "conf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "conf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "conf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "conf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "intlconf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "intlconf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "intlconf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "intlconf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "intlconf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "intlconf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "masters", "stage_of": "MR07", "before": "MR07", "step": {"id": "MREM", "t": "Emails: Masters Retreat invitation emails", "c": "EML", "when": {"k": "before", "d": 60}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "under", "wf": "masters", "main": "MREM", "steps": ["MR03", "MR05", "MR07", "MR11"]},
  {"op": "role", "wf": "masters", "steps": ["MREM", "MR07", "MR11"], "role": "crm-automations"},
  {"op": "role", "wf": "masters", "steps": ["MR05"], "role": "member-comms"},
  {"op": "role", "wf": "masters", "steps": ["MR03"], "role": "graphic-designer"},
  {"op": "drop", "wf": "nztour", "steps": ["NZTEM1", "NZTPE1"]},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM", "t": "Emails: NZ tour promo emails", "c": "EML", "when": {"k": "first", "d": 49}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM2", "t": "Create the NZ tour promo email banners", "c": "GFX", "when": {"k": "first", "d": 56}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTEM", "steps": ["NZTEM2", "NZT14"]},
  {"op": "wait", "wf": "nztour", "step": "NZT14", "dep": "NZTEM2"},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPEM", "t": "Emails: thank-you emails for this city", "c": "EML", "when": {"k": "after", "d": 1}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPE2", "t": "Create the thank-you email banner", "c": "GFX", "when": {"k": "before", "d": 3}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTPEM", "steps": ["NZTPE2", "NZTP5"]},
  {"op": "wait", "wf": "nztour", "step": "NZTP5", "dep": "NZTPE2"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM", "NZT14", "NZTPEM", "NZTP5"], "role": "crm-automations"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM2", "NZTPE2"], "role": "graphic-designer"},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM", "t": "Emails: this month's A-Team emails", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM1", "t": "Write this month's A-Team reminder email copy (3-day and 24-hour)", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms"}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM2", "t": "Provide this month's A-Team email banner (season's approved design)", "c": "GFX", "when": {"k": "first", "d": 21}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "ateam", "main": "ATEM", "steps": ["ATEM1", "ATEM2", "AT02", "AT04"]},
  {"op": "wait", "wf": "ateam", "step": "AT02", "dep": "ATEM2"},
  {"op": "wait", "wf": "ateam", "step": "AT04", "dep": "ATEM1"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM", "AT02", "AT04"], "role": "crm-automations"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM1"], "role": "member-comms"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM2"], "role": "graphic-designer"}
]$ops$::jsonb;
  ref jsonb;            -- the whole event reference
  orig jsonb;           -- WF before the changes
  roles_before jsonb := '{}';
  main_desc text;
  o jsonb; w jsonb; wid text; s text; p int[]; b int[]; m int[]; steps jsonb; aft jsonb; at int; pre text; d int;
  r record; changed text[] := '{}';
BEGIN
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF ref IS NULL THEN RAISE EXCEPTION 'The event reference (cc_settings eventref) is missing.'; END IF;
  orig := ref->'WF';
  main_desc := ops->0->>'main_desc';
  SELECT coalesce(jsonb_object_agg(k, public.cc_workflow_roles(k)), '{}') INTO roles_before FROM jsonb_object_keys(orig) k;

  -- Deep Dive, Online Round Table Day, Wealth Building Summit (and any copy of them):
  -- "Graphic assets (… email banners …)" (Albert) + "Email copies: …" (Lyn) + a new Ontraport step (Kevin).
  FOR r IN
    SELECT wk.key AS wid,
      (SELECT sp.v FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' LIKE 'Email copies:%' AND sp.v->'when'->>'k' = 'before' LIMIT 1) AS copy,
      (SELECT sp.v->>'id' FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' ILIKE 'Graphic assets%email banners%' LIMIT 1) AS gfx
    FROM jsonb_each(orig) wk
  LOOP
    CONTINUE WHEN r.copy IS NULL;
    pre := regexp_replace(r.copy->>'id', '[0-9]+$', '');
    d := greatest(coalesce((r.copy->'when'->>'d')::int, 8) - 7, 1);
    ops := jsonb_build_array(
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id', 'before', coalesce(r.gfx, r.copy->>'id'),
        'step', jsonb_build_object('id', pre || 'EM', 't', 'Emails: promotional/newsletter, confirmation and reminder emails',
          'c', 'EML', 'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator', 'desc', main_desc)),
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id',
        'step', jsonb_build_object('id', pre || 'EM1', 't', 'Set up, test and schedule the emails in Ontraport', 'c', 'EML',
          'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator',
          'desc', 'Build the promotional/newsletter, confirmation and reminder emails in Ontraport with the approved copy and banners, send a test, then schedule them.')),
      jsonb_build_object('op', 'under', 'wf', r.wid, 'main', pre || 'EM', 'steps', jsonb_build_array(r.gfx, r.copy->>'id', pre || 'EM1')),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.copy->>'id'),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.gfx),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(pre || 'EM', pre || 'EM1'), 'role', 'crm-automations'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.copy->>'id'), 'role', 'member-comms'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.gfx), 'role', 'graphic-designer')
    ) || ops;
  END LOOP;

  FOR o IN SELECT v FROM jsonb_array_elements(ops) v WHERE v ? 'op' LOOP
    wid := o->>'wf';
    w := ref->'WF'->wid;
    CONTINUE WHEN w IS NULL;

    IF o->>'op' = 'add' THEN
      -- add a step (unless one with its id exists) to the stage of another step, before a given step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->'step'->>'id' LIMIT 1;
      CONTINUE WHEN p IS NOT NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'stage_of' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      b := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO b FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'before' LIMIT 1;
      steps := w->'stages'->m[1]->'steps';
      at := CASE WHEN b IS NOT NULL AND b[1] = m[1] THEN b[2] ELSE jsonb_array_length(steps) END;
      SELECT jsonb_agg(v ORDER BY ord) INTO steps FROM (
        SELECT v, (i - 1)::numeric AS ord FROM jsonb_array_elements(steps) WITH ORDINALITY e(v, i)
        UNION ALL SELECT o->'step', at - 0.5) x;
      w := jsonb_set(w, ARRAY['stages', m[1]::text, 'steps'], steps);

    ELSIF o->>'op' = 'under' THEN
      -- make steps subtasks of a main step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'main' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      FOR s IN SELECT jsonb_array_elements_text(o->'steps') LOOP
        p := NULL;
        SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
          jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = s LIMIT 1;
        IF p IS NOT NULL THEN
          w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'parent'], to_jsonb(o->>'main'));
        END IF;
      END LOOP;

    ELSIF o->>'op' = 'wait' THEN
      -- a step also waits for another
      p := NULL; m := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'step' LIMIT 1;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'dep' LIMIT 1;
      CONTINUE WHEN p IS NULL OR m IS NULL;
      aft := coalesce(w->'stages'->p[1]->'steps'->p[2]->'after', '[]');
      CONTINUE WHEN aft ? (o->>'dep');
      w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'after'], aft || to_jsonb(o->>'dep'));

    ELSIF o->>'op' = 'drop' THEN
      -- remove steps (and anything waiting for them)
      SELECT jsonb_agg(jsonb_set(st.v, '{steps}', coalesce((
        SELECT jsonb_agg(CASE WHEN sp.v ? 'after' THEN jsonb_set(sp.v, '{after}', coalesce(
                   (SELECT jsonb_agg(a) FROM jsonb_array_elements_text(sp.v->'after') a
                     WHERE NOT (o->'steps') ? a), '[]')) ELSE sp.v END ORDER BY sp.j)
        FROM jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j)
        WHERE NOT (o->'steps') ? (sp.v->>'id')), '[]')) ORDER BY st.i)
      INTO steps FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i);
      w := jsonb_set(w, '{stages}', steps);
      DELETE FROM public.cc_step_roles
      WHERE workflow = wid AND step_id IN (SELECT jsonb_array_elements_text(o->'steps'));

    ELSIF o->>'op' = 'role' THEN
      -- who each step goes to (only steps that exist)
      INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
      SELECT wid, x, o->>'role' FROM jsonb_array_elements_text(o->'steps') x
      WHERE EXISTS (SELECT 1 FROM public.cc_roles WHERE id = o->>'role')
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(w->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
                    WHERE sp.v->>'id' = x)
      ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
    END IF;

    ref := jsonb_set(ref, ARRAY['WF', wid], w);
  END LOOP;

  -- Save: a new revision and a history entry for each changed workflow (as the Workflows page does).
  FOR wid IN SELECT k FROM jsonb_object_keys(ref->'WF') k LOOP
    CONTINUE WHEN (ref->'WF'->wid) - 'rev' = coalesce(orig->wid, '{}') - 'rev';
    ref := jsonb_set(ref, ARRAY['WF', wid],
      ((ref->'WF'->wid) - 'rev') || jsonb_build_object('rev', coalesce((orig->wid->>'rev')::int, 0) + 1));
    INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
    VALUES (wid, 'save', 'Email steps grouped under one main email task (Kevin), with copy (Lyn) and graphics (Albert) steps',
            orig->wid, ref->'WF'->wid, 'Command Centre', roles_before->wid, public.cc_workflow_roles(wid));
    changed := changed || wid;
  END LOOP;
  UPDATE public.cc_settings SET value = ref, updated_at = now() WHERE key = 'eventref';
  RAISE NOTICE 'Workflows changed: %', CASE WHEN cardinality(changed) = 0 THEN 'none (already done)' ELSE array_to_string(changed, ', ') END;
END
$seed$;

-- Check: each workflow's main email task and its steps.
SELECT w.key AS workflow, sp.v->>'parent' AS main_task, string_agg(sp.v->>'id', ', ') AS steps
FROM public.cc_settings s, jsonb_each(s.value->'WF') w,
     jsonb_array_elements(w.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
WHERE s.key = 'eventref' AND sp.v ? 'parent'
GROUP BY 1, 2 ORDER BY 1, 2;
