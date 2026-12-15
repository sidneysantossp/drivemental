-- Align the canonical 30-day product code with the reading insert access guard.
-- ESSENTIAL_3D deliberately remains limited to profiles.primary_area_id.
-- The application access_grants RPC keeps user_access_plans in sync for compatibility.

create or replace function public.can_insert_reading(
  target_user_id uuid,
  target_area_id text,
  target_reading_date date
)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select
    target_user_id = (select auth.uid())
    and (
      exists (
        select 1
        from public.admin_roles role_check
        where role_check.user_id = target_user_id
          and role_check.is_active = true
          and role_check.role in ('owner', 'admin')
      )
      or exists (
        select 1
        from public.user_access_plans access_check
        where access_check.user_id = target_user_id
          and access_check.plan_id in (
            'COMPLETE_30D',
            'premium',
            'mentor',
            'monthly',
            'guided',
            'drive',
            'drive-astral',
            'jornada-guiada'
          )
          and access_check.status in ('active', 'courtesy')
          and access_check.starts_at <= now()
          and (access_check.expires_at is null or access_check.expires_at > now())
      )
      or exists (
        select 1
        from public.profiles profile_check
        where profile_check.user_id = target_user_id
          and profile_check.primary_area_id = target_area_id
      )
    )
    and not exists (
      select 1
      from public.readings existing
      where existing.user_id = target_user_id
        and existing.focus_area_id = target_area_id
        and existing.reading_date = target_reading_date
        and existing.reading_status = 'completed'
    );
$function$;

comment on function public.can_insert_reading(uuid, text, date) is
  'Allows owners/admins, active complete 30-day plans, and the user primary area; one completed reading per area/day.';
