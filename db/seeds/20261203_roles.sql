-- Command Centre roles from the compiled job descriptions (Dec 2026), who fills each, and a draft of which
-- role does each workflow step. Run once in Supabase -> SQL Editor after 20261203_02_command_centre_roles.sql.
-- Safe to re-run: existing roles and step assignments are kept (edit them in Command Centre -> Roles and
-- Events & workflows -> Workflows).

begin;

-- Roles and the people in them (matched by the name on the Command Centre team list).
with r(id, title, person, backup, sort) as (values
  ('team-leader',        'Team Leader & Project Manager',              'Monica Villarias',    null,          1),
  ('general-manager',    'General Manager',                            'Joshua Taylor',       null,          2),
  ('executive-assistant','Executive Assistant to the General Manager', 'Joy Torres',          null,          3),
  ('management-assistant','Management Assistant',                      'Belle Dagooc',        null,          4),
  ('consultant',         'Business Blueprint Consultant',              'Luke Taylor',         'Rodney Owen', 5),
  ('studio-events',      'Studio & Events Coordinator',                'Finn Beaumont',       null,          6),
  ('outbound-support',   'Outbound Connections & Support Officer',     'Wayne Maxilom',       null,          7),
  ('member-concierge',   'Member Concierge',                           'Trisha Sia',          null,          8),
  ('member-comms',       'Member Communications Officer',              'Lyn Ybanez',          null,          9),
  ('crm-automations',    'CRM & Automations Champion',                 'Kevin Chris Durango', null,         10),
  ('special-projects',   'Development & Automation Specialist',        'Jerson Putis Jr.',    null,         11),
  ('tech-infrastructure','Web & Infrastructure Developer',             'Irvin Garcia',        null,         12),
  ('onebrain-support',   '1Brain Support & Systems Champion',          'Florence Nonato',     null,         13),
  ('graphic-designer',   'Graphic Designer',                           'Albert Adalid',       null,         14),
  ('content-coordinator','Multimedia Coordinator & Photographer',      'Ryly Pontino',        null,         15),
  ('video-editor',       'Video Editor',                               'Jeffrey Alipio',      null,         16),
  ('accounts-operations','Accounts & Operations Support Officer',      'Ali Cabalhin',        null,         17)
)
insert into public.cc_roles (id, title, person_id, backup_person_id, sort)
select r.id, r.title,
       (select p.id from public.cc_people p where lower(p.name) = lower(r.person) limit 1),
       (select p.id from public.cc_people p where lower(p.name) = lower(r.backup) limit 1),
       r.sort
from r
on conflict (id) do nothing;

-- Draft: which role does each workflow step (from the job descriptions; review and adjust in the app).
with s(workflow, step_id, role_id) as (values
  -- Conference (in-person)
  ('conf','C01','general-manager'),      ('conf','C02','team-leader'),          ('conf','C03','management-assistant'),
  ('conf','C04','management-assistant'), ('conf','C05','graphic-designer'),     ('conf','C06','graphic-designer'),
  ('conf','C07','management-assistant'), ('conf','C08','graphic-designer'),     ('conf','C09','outbound-support'),
  ('conf','C10','member-comms'),         ('conf','C11','member-comms'),         ('conf','C12','member-comms'),
  ('conf','C13','member-comms'),         ('conf','C14','team-leader'),          ('conf','C15','graphic-designer'),
  ('conf','C16','studio-events'),        ('conf','C17','studio-events'),        ('conf','C18','crm-automations'),
  ('conf','C19','crm-automations'),      ('conf','C20','crm-automations'),      ('conf','C21','crm-automations'),
  ('conf','C22','crm-automations'),      ('conf','C23','crm-automations'),      ('conf','C24','content-coordinator'),
  ('conf','C25','content-coordinator'),  ('conf','C26','content-coordinator'),  ('conf','C27','content-coordinator'),
  ('conf','C28','content-coordinator'),  ('conf','C29','content-coordinator'),  ('conf','C30','member-comms'),
  ('conf','C31','content-coordinator'),  ('conf','C32','member-concierge'),     ('conf','C33','member-concierge'),
  ('conf','C34','tech-infrastructure'),  ('conf','C35','management-assistant'), ('conf','C36','crm-automations'),
  ('conf','C37','management-assistant'), ('conf','C38','outbound-support'),     ('conf','C39','outbound-support'),
  ('conf','C40','outbound-support'),     ('conf','C41','member-comms'),         ('conf','C42','video-editor'),
  ('conf','C43','tech-infrastructure'),  ('conf','C44','management-assistant'), ('conf','C45','content-coordinator'),
  -- Deep Dive
  ('dd','DD01','management-assistant'),  ('dd','DD02','graphic-designer'),      ('dd','DD03','executive-assistant'),
  ('dd','DD04','member-comms'),          ('dd','DD05','content-coordinator'),   ('dd','DD06','tech-infrastructure'),
  ('dd','DD07','content-coordinator'),   ('dd','DD08','content-coordinator'),   ('dd','DD09','content-coordinator'),
  ('dd','DD10','management-assistant'),  ('dd','DD11','outbound-support'),      ('dd','DD12','outbound-support'),
  ('dd','DD13','outbound-support'),      ('dd','DD14','member-comms'),          ('dd','DD15','member-concierge'),
  ('dd','DD16','member-concierge'),      ('dd','DD17','outbound-support'),      ('dd','DD18','content-coordinator'),
  ('dd','DD19','tech-infrastructure'),   ('dd','DD20','video-editor'),          ('dd','DD21','content-coordinator'),
  -- Workshop Wednesday (monthly)
  ('ww','WM01','video-editor'),          ('ww','WM02','tech-infrastructure'),   ('ww','WM03','member-comms'),
  ('ww','WM04','graphic-designer'),      ('ww','WM05','graphic-designer'),      ('ww','WM06','content-coordinator'),
  ('ww','WS01','management-assistant'),  ('ww','WS02','onebrain-support'),      ('ww','WS03','management-assistant'),
  ('ww','WS04','management-assistant'),  ('ww','WS05','content-coordinator'),   ('ww','WS06','outbound-support'),
  ('ww','WS07','member-comms'),          ('ww','WS08','outbound-support'),      ('ww','WS09','video-editor'),
  ('ww','WS10','tech-infrastructure'),   ('ww','WS11','video-editor'),          ('ww','WS12','content-coordinator')
)
insert into public.cc_step_roles (workflow, step_id, role_id)
select workflow, step_id, role_id from s
on conflict (workflow, step_id) do nothing;

commit;

-- Check: every role should show a person (Business Blueprint Consultant also a backup), 84 steps assigned.
select r.title, p.name as person, b.name as backup
from public.cc_roles r
left join public.cc_people p on p.id = r.person_id
left join public.cc_people b on b.id = r.backup_person_id
order by r.sort;
select count(*) as steps_with_a_role from public.cc_step_roles;
