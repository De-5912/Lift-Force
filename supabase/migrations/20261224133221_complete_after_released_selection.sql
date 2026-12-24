-- Keep released selections for history without treating them as unfinished work.
-- Extend the existing completion path so its counters and notifications remain
-- in the original transaction. Abort on a differing function definition.
do $migration$
declare
  old_clause constant text := 'where job_id=j.id and status<>''COMPLETED'') and not exists(select 1 from public.job_roles';
  new_clause constant text := 'where job_id=j.id and status in (''SELECTED'',''CONFIRMED'')) and not exists(select 1 from public.job_roles';
  definition text := pg_get_functiondef('private.command(jsonb)'::regprocedure);
  position_first integer := strpos(definition,old_clause);
begin
  if position_first=0 or strpos(substr(definition,position_first+length(old_clause)),old_clause)>0 then
    raise exception 'Review the deployed command completion condition before applying this migration';
  end if;
  execute replace(definition,old_clause,new_clause);
end $migration$;
