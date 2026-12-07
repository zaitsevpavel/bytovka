begin;
-- This installation has one server-side bank token. Assign it to at most one person.
create unique index if not exists bytovka_single_bank_owner on bytovka.personal_profiles(bank_owner) where bank_owner;
create table bytovka.bank_settings (
  owner_id uuid primary key references bytovka.personal_profiles(member_id) on delete cascade,
  selected text,
  token_tag text,
  shared_status boolean not null default false,
  approved_total bigint check(approved_total >= 0),
  version bigint not null default 0
);
alter table bytovka.bank_settings enable row level security;

-- Only the Edge Function may resolve a verified Auth user to this private configuration.
create function public.bytovka_bank_context(caller uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('owner', coalesce(p.member_id=m.id,false),
    'selected', s.selected, 'tokenTag',s.token_tag,'shared',coalesce(s.shared_status,false),
    'approvedTotal',s.approved_total,'version',coalesce(s.version,0))
  from bytovka.devices d join bytovka.members m on m.id=d.member_id
  left join (bytovka.personal_profiles p join bytovka.members owner on owner.id=p.member_id)
    on owner.home_id=m.home_id and p.bank_owner
  left join bytovka.bank_settings s on s.owner_id=p.member_id
  where d.user_id=caller
$$;
create function public.bytovka_bank_update(caller uuid,expected bigint,account_key text,secret_tag text,share boolean,goods_total bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare person uuid; next_version bigint;
begin
  select p.member_id into strict person from bytovka.devices d join bytovka.personal_profiles p on p.member_id=d.member_id
  where d.user_id=caller and p.bank_owner;
  if account_key is not null and length(account_key) not between 1 and 200 then raise exception 'invalid_account'; end if;
  if (account_key is null) <> (secret_tag is null) or (secret_tag is not null and secret_tag !~ '^[a-f0-9]{64}$') then raise exception 'invalid_binding'; end if;
  insert into bytovka.bank_settings(owner_id) values(person) on conflict do nothing;
  update bytovka.bank_settings set selected=account_key,token_tag=secret_tag,
    shared_status=share and account_key is not null, approved_total=case when share then goods_total else null end,version=version+1
    where owner_id=person and version=expected returning version into next_version;
  if not found then raise exception 'revision_conflict'; end if;
  return next_version;
end $$;
revoke all on function public.bytovka_bank_context(uuid),public.bytovka_bank_update(uuid,bigint,text,text,boolean,bigint) from public,anon,authenticated;
grant execute on function public.bytovka_bank_context(uuid),public.bytovka_bank_update(uuid,bigint,text,text,boolean,bigint) to service_role;
notify pgrst,'reload schema';
commit;
