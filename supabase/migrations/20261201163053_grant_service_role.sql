-- The API and admin tooling use the secret key (service_role). It bypasses
-- RLS but still needs table-level grants, and this project doesn't grant
-- new tables to service_role automatically. init_core only granted
-- authenticated, so test:rls failed with "permission denied".
grant select, insert, update, delete
  on public.organizations, public.memberships, public.projects, public.tasks
  to service_role;
