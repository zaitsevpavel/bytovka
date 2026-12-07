begin;

-- Keep this key in platform database backups along with the persistent member and home IDs.
create table bytovka.backup_seal (
  singleton boolean primary key check (singleton),
  secret bytea not null check (length(secret) = 32)
);
alter table bytovka.backup_seal enable row level security;
insert into bytovka.backup_seal values (true, extensions.gen_random_bytes(32));

create function bytovka.backup_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['tasks','recipes','slots','stock','work','extra','approved','hidden','tz',
    'quietStart','quietEnd','weightBias','store','products','deliveries','excludedRecipes',
    'weekExcludedRecipes','cartTransferred','cartConfirmed']::text[]
$$;

create function bytovka.backup_members(view_data jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(p->>'id' order by p->>'id') from jsonb_array_elements(view_data->'members') p
$$;

create function bytovka.backup_signature(payload text) returns text
language sql stable set search_path = '' as $$
  select encode(extensions.hmac(convert_to(payload,'UTF8'), secret,'sha256'),'hex')
  from bytovka.backup_seal where singleton
$$;

create function public.bytovka_export_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.bytovka_read(); shared jsonb; payload jsonb;
begin
  if v is null then raise exception 'membership_required'; end if;
  select jsonb_object_agg(key,value) into shared from jsonb_each(v->'doc')
  where key = any (bytovka.backup_fields());
  payload := jsonb_build_object('format','bytovka-home-v1','home',v->'home',
    'revision',v->'revision','created',now(),'members',bytovka.backup_members(v),'doc',shared);
  return jsonb_build_object('payload',payload::text,'signature',bytovka.backup_signature(payload::text));
end $$;

create function bytovka.verify_backup(archive jsonb, v jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare payload jsonb;
begin
  if v is null then raise exception 'membership_required'; end if;
  if jsonb_typeof(archive->'payload') is distinct from 'string' or octet_length(archive->>'payload')>1750000
    or (archive->>'signature') is null or (archive->>'signature') !~ '^[a-f0-9]{64}$'
    or (archive->>'signature') is distinct from bytovka.backup_signature(archive->>'payload') then
    raise exception 'invalid_backup';
  end if;
  payload := (archive->>'payload')::jsonb;
  if (payload->>'format') is distinct from 'bytovka-home-v1' then raise exception 'invalid_backup'; end if;
  if (payload->>'home') is distinct from (v->>'home') then raise exception 'different_home'; end if;
  if payload->'members' is distinct from bytovka.backup_members(v) then raise exception 'roster_changed'; end if;
  return payload;
end $$;

create function bytovka.backup_counts(doc jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('tasks',jsonb_array_length(doc->'tasks'),'recipes',jsonb_array_length(doc->'recipes'),
    'slots',jsonb_array_length(doc->'slots'),'stock',jsonb_array_length(doc->'stock'),
    'work',jsonb_array_length(doc->'work'),'extra',jsonb_array_length(doc->'extra'),
    'deliveries',jsonb_array_length(coalesce(doc->'deliveries','[]'::jsonb)))
$$;

create function public.bytovka_preview_backup(archive jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.bytovka_read(); payload jsonb;
begin
  payload := bytovka.verify_backup(archive,v);
  return jsonb_build_object('expected',v->'revision','sourceRevision',payload->'revision','created',payload->'created',
    'current',bytovka.backup_counts(v->'doc'),'saved',bytovka.backup_counts(payload->'doc'));
end $$;

create function public.bytovka_restore_home(archive jsonb, expected bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.bytovka_read(); payload jsonb;
begin
  payload := bytovka.verify_backup(archive,v);
  -- Preserve fields owned by newer modules and use the ordinary compare-and-swap write.
  perform public.bytovka_save(expected, ((v->'doc') - bytovka.backup_fields()) || (payload->'doc'));
end $$;

create table bytovka.provider_failures (
  day date not null, provider text not null check (provider in ('lenta','vkusvill')),
  failures bigint not null check (failures > 0),
  primary key (day,provider)
);
alter table bytovka.provider_failures enable row level security;
create function public.bytovka_provider_failed(source text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into bytovka.provider_failures (day,provider,failures)
  values ((now() at time zone 'UTC')::date, source, 1)
  on conflict (day,provider) do update set failures = bytovka.provider_failures.failures + 1;
end $$;

create function public.bytovka_ops_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('observed',now(),
    'pushOutstandingClaims',(select count(*) from bytovka.deliveries where not delivered),
    'pushExpiredClaims',(select count(*) from bytovka.deliveries where not delivered and claimed_at < now() - interval '5 minutes'),
    'pushDeliveredClaims24h',(select count(*) from bytovka.deliveries where delivered and claimed_at >= now() - interval '1 day'),
    'aiRequestsToday',(select coalesce(sum(requests),0) from bytovka.food_usage where usage_day=(now() at time zone 'UTC')::date),
    'aiHouseholdsAtDailyLimit',(select count(*) from bytovka.food_usage where usage_day=(now() at time zone 'UTC')::date and requests >= 4),
    'catalogErrorsToday',coalesce((select jsonb_object_agg(provider,failures) from bytovka.provider_failures
      where day=(now() at time zone 'UTC')::date),'{}'::jsonb))
$$;

revoke all on function bytovka.backup_fields(), bytovka.backup_members(jsonb), bytovka.backup_signature(text),
  bytovka.verify_backup(jsonb,jsonb), bytovka.backup_counts(jsonb), public.bytovka_export_home(),
  public.bytovka_preview_backup(jsonb), public.bytovka_restore_home(jsonb,bigint), public.bytovka_provider_failed(text),
  public.bytovka_ops_summary() from public, anon, authenticated;
grant execute on function public.bytovka_export_home(), public.bytovka_preview_backup(jsonb),
  public.bytovka_restore_home(jsonb,bigint) to authenticated;
grant execute on function public.bytovka_provider_failed(text), public.bytovka_ops_summary() to service_role;
notify pgrst,'reload schema';
commit;
