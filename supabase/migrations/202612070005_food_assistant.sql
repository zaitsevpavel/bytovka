begin;
create table if not exists bytovka.food_usage (
  home_id uuid primary key references bytovka.homes(id) on delete cascade,
  usage_day date not null,
  requests integer not null check (requests between 1 and 4)
);
alter table bytovka.food_usage enable row level security;
revoke all on bytovka.food_usage from public, anon, authenticated;

create or replace function public.bytovka_food_allowance(consume boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare family uuid; utc_day date := (now() at time zone 'UTC')::date;
begin
  select m.home_id into family from bytovka.devices d
    join bytovka.members m on m.id = d.member_id where d.user_id = auth.uid();
  if family is null then raise exception 'household_required'; end if;
  if consume is not true then return true; end if;
  insert into bytovka.food_usage as u (home_id, usage_day, requests)
    values (family, utc_day, 1)
    on conflict (home_id) do update set usage_day = utc_day,
      requests = case when u.usage_day = utc_day then u.requests + 1 else 1 end
      where u.usage_day <> utc_day or u.requests < 4;
  return found;
end $$;
revoke all on function public.bytovka_food_allowance(boolean) from public, anon;
grant execute on function public.bytovka_food_allowance(boolean) to authenticated;
commit;
