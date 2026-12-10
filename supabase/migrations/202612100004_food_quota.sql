begin;
alter table bytovka.food_usage drop constraint food_usage_requests_check,
  add constraint food_usage_requests_check check (requests between 0 and 100);

-- requests counts settled attempts. A live reservation holds one of the same 100 places.
create table bytovka.food_attempts (
  home_id uuid not null references bytovka.homes(id) on delete cascade,
  token uuid not null,
  usage_day date not null,
  expires_at timestamptz not null,
  state text not null check (state in ('reserved','charged','released')),
  primary key (home_id,token)
);
alter table bytovka.food_attempts enable row level security;
revoke all on bytovka.food_attempts from public, anon, authenticated;

create function bytovka.food_quota_at(family uuid, stamp timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with day as (select (stamp at time zone 'UTC')::date as utc)
  select jsonb_build_object('limit',100,
    'remaining',100-coalesce((select requests from bytovka.food_usage where home_id=family and usage_day=day.utc),0)
       -(select count(*) from bytovka.food_attempts where home_id=family and usage_day=day.utc
           and state='reserved' and expires_at>stamp),
    'resetAt',(day.utc + 1)::timestamp at time zone 'UTC')
  from day
$$;

create function public.bytovka_food_quota()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('home',m.home_id,'quota',bytovka.food_quota_at(m.home_id,statement_timestamp()))
    from bytovka.devices d join bytovka.members m on m.id=d.member_id where d.user_id=auth.uid()
$$;

create function public.bytovka_food_attempt(family uuid, ticket uuid, operation text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare stamp timestamptz; utc_day date; attempt bytovka.food_attempts%rowtype;
        result text; quota jsonb;
begin
  if ticket is null or operation is null or operation not in ('reserve','charge','release') then
    raise exception 'invalid_food_attempt';
  end if;
  insert into bytovka.food_usage(home_id,usage_day,requests)
    values (family,(clock_timestamp() at time zone 'UTC')::date,0) on conflict (home_id) do nothing;
  perform 1 from bytovka.food_usage where home_id=family for update;
  -- Pick the day after acquiring the lock: a waiter can cross midnight.
  stamp := clock_timestamp();
  utc_day := (stamp at time zone 'UTC')::date;
  update bytovka.food_usage set usage_day=utc_day, requests=0 where home_id=family and usage_day<>utc_day;
  delete from bytovka.food_attempts where home_id=family and usage_day<utc_day-1;
  select * into attempt from bytovka.food_attempts where home_id=family and token=ticket;
  if not found then
    if operation='reserve' then
      quota := bytovka.food_quota_at(family,stamp);
      if (quota->>'remaining')::int=0 then
        return jsonb_build_object('state','exhausted','quota',quota);
      end if;
      insert into bytovka.food_attempts values(family,ticket,utc_day,stamp+interval '2 minutes','reserved');
      result := 'reserved';
    else
      result := 'missing';
    end if;
  elsif attempt.state <> 'reserved' then
    result := attempt.state;
  elsif operation='release' or attempt.expires_at<=stamp then
    update bytovka.food_attempts set state='released' where home_id=family and token=ticket;
    result := 'released';
  elsif operation='charge' then
    update bytovka.food_attempts set state='charged' where home_id=family and token=ticket;
    -- The previous day's reservation never changes today's counter.
    update bytovka.food_usage set requests=requests+1 where home_id=family and usage_day=attempt.usage_day;
    result := 'charged';
  else
    result := 'reserved';
  end if;
  return jsonb_build_object('state',result,'quota',bytovka.food_quota_at(family,stamp));
end $$;
revoke all on function bytovka.food_quota_at(uuid,timestamptz), public.bytovka_food_quota(),
  public.bytovka_food_attempt(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.bytovka_food_quota() to authenticated;
grant execute on function public.bytovka_food_attempt(uuid,uuid,text) to service_role;

-- The previous Edge revision can still run while the new function is deploying.
create or replace function public.bytovka_food_allowance(consume boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare family uuid := (public.bytovka_food_quota()->>'home')::uuid; ticket uuid := gen_random_uuid();
begin
  if family is null then raise exception 'household_required'; end if;
  if not coalesce(consume,false) then return true; end if;
  if public.bytovka_food_attempt(family,ticket,'reserve')->>'state' <> 'reserved' then return false; end if;
  return public.bytovka_food_attempt(family,ticket,'charge')->>'state'='charged';
end $$;

create or replace function public.bytovka_ops_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('observed',now(),
    'pushOutstandingClaims',(select count(*) from bytovka.deliveries where not delivered),
    'pushExpiredClaims',(select count(*) from bytovka.deliveries where not delivered and claimed_at < now() - interval '5 minutes'),
    'pushDeliveredClaims24h',(select count(*) from bytovka.deliveries where delivered and claimed_at >= now() - interval '1 day'),
    'aiRequestsToday',(select coalesce(sum(requests),0) from bytovka.food_usage where usage_day=(now() at time zone 'UTC')::date),
    'aiHouseholdsAtDailyLimit',(select count(*) from bytovka.food_usage where usage_day=(now() at time zone 'UTC')::date and requests >= 100),
    'catalogErrorsToday',coalesce((select jsonb_object_agg(provider,failures) from bytovka.provider_failures
      where day=(now() at time zone 'UTC')::date),'{}'::jsonb))
$$;

notify pgrst,'reload schema';
commit;
