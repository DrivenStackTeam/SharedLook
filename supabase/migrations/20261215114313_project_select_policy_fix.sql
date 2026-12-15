-- create_project broke under the task_assignment policy: it inserts into
-- projects with "returning id", and RETURNING applies the select policy to
-- the brand-new row. That policy was just can_see_project(id), which looks
-- the project up in public.projects — a stable function sees the statement's
-- starting snapshot, where the row doesn't exist yet, so the lookup found
-- nothing and even the owner was refused.
--
-- The fix: check owner/office on the row's own organization_id column, no
-- table lookup, and keep the helper as the crew path only. Crew never
-- insert projects — they only read rows that already exist — so the
-- snapshot trap can't reach them. Rule for future policies: an expression
-- that runs during "insert ... returning" must judge the new row by its own
-- columns, never by looking the row up in its own table.

drop policy "Owner, office and assigned crew can read projects" on public.projects;

create policy "Owner, office and assigned crew can read projects"
  on public.projects for select to authenticated
  using (
    private.has_role(organization_id, array['owner', 'office'])
    or private.can_see_project(id)
  );
