begin;
create table if not exists bytovka.personal_profiles (
  member_id uuid primary key references bytovka.members(id) on delete cascade,
  lactose_free boolean not null default false,
  preset jsonb,
  bank_owner boolean not null default false
);
create table if not exists bytovka.personal_invites (
  token_hash bytea primary key references bytovka.invites(token_hash) on delete cascade,
  lactose_free boolean not null default false,
  preset jsonb,
  bank_owner boolean not null default false
);
alter table bytovka.personal_profiles enable row level security;
alter table bytovka.personal_invites enable row level security;

-- Keep the existing invite/recovery flow inside the same transaction as the private grant.
alter function public.bytovka_enter(text,text,jsonb) set schema bytovka;
revoke all on function bytovka.bytovka_enter(text,text,jsonb) from public, anon, authenticated;
create function public.bytovka_enter(code text, display_name text, seed jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; gift bytovka.personal_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,0));
  if public.bytovka_read() is null then
    select p.* into gift from bytovka.personal_invites p join bytovka.invites i using(token_hash)
    where i.token_hash=extensions.digest(code,'sha256') and i.expires_at>now() for update of i;
  end if;
  result:=bytovka.bytovka_enter(code,display_name,seed);
  if gift.token_hash is not null then
    insert into bytovka.personal_profiles(member_id,lactose_free,preset,bank_owner)
    values ((result->>'me')::uuid,gift.lactose_free,gift.preset,gift.bank_owner);
  end if;
  return result;
end $$;

create function public.bytovka_personal() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('lactoseFree',coalesce(p.lactose_free,false),'preset',p.preset,'bankOwner',coalesce(p.bank_owner,false))
  from bytovka.devices d left join bytovka.personal_profiles p on p.member_id=d.member_id
  where d.user_id=auth.uid()
$$;
create function public.bytovka_set_diet(enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare person uuid;
begin
  select member_id into strict person from bytovka.devices where user_id=auth.uid();
  insert into bytovka.personal_profiles(member_id,lactose_free) values(person,enabled)
  on conflict(member_id) do update set lactose_free=excluded.lactose_free;
end $$;
revoke all on function public.bytovka_enter(text,text,jsonb),public.bytovka_personal(),public.bytovka_set_diet(boolean) from public,anon;
grant execute on function public.bytovka_enter(text,text,jsonb),public.bytovka_personal(),public.bytovka_set_diet(boolean) to authenticated;
notify pgrst,'reload schema';
commit;
