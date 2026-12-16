-- Read-only check: is the Marketing video upload / revisions setup in place, and what level does each
-- Marketing person have? Changes nothing. Run in Supabase → SQL Editor and read the "ok" column.
SELECT 'Video intake SQL (20261219_01) run' AS "check",
       (EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'marketing_content' AND column_name = 'uploaded_by')
        AND to_regclass('public.marketing_notifications') IS NOT NULL) AS ok,
       'If false: run db/migrations/20261219_01_marketing_video_intake.sql' AS "what to do"
UNION ALL
SELECT 'Revisions SQL (20261219_02) run',
       (EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'marketing_content' AND column_name = 'video_version')
        AND to_regprocedure('public.marketing_request_changes(uuid,text,uuid,date,text)') IS NOT NULL),
       'If false: run db/migrations/20261219_02_marketing_revisions.sql (after 01)'
UNION ALL
SELECT 'Video editor level allowed',
       coalesce((SELECT pg_get_constraintdef(oid) LIKE '%editor%' FROM pg_constraint
                 WHERE conname = 'marketing_members_level_check'), false),
       'If false: run 20261219_01 (it adds the Video editor and Scheduler levels)'
UNION ALL
SELECT 'At least one Video editor set',
       EXISTS (SELECT 1 FROM public.marketing_members WHERE level = 'editor'),
       'If false: Command Centre › Marketing › Access: set Jeffrey and Ryly to Video editor'
UNION ALL
SELECT 'At least one Scheduler set',
       EXISTS (SELECT 1 FROM public.marketing_members WHERE level = 'scheduler'),
       'If false: Command Centre › Marketing › Access: set Wayne to Scheduler';

-- Everyone with Marketing access and their level (Ryly should say editor).
SELECT p.name, m.level, p.active
FROM public.marketing_members m JOIN public.cc_people p ON p.id = m.person_id
ORDER BY m.level, p.name;
