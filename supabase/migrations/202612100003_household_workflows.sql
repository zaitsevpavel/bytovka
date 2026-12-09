begin;
alter table bytovka.members add column preferred_store jsonb;

create function public.bytovka_my_store() returns jsonb
language sql stable security definer set search_path = '' as $$
 select m.preferred_store from bytovka.devices d join bytovka.members m on m.id = d.member_id where d.user_id = auth.uid()
$$;

create function public.bytovka_set_my_store(selection jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if jsonb_typeof(selection) is distinct from 'object' or coalesce(selection->>'id','') !~ '^[0-9]{1,8}$'
    or length(trim(coalesce(selection->>'address',''))) not between 1 and 240 then raise exception 'invalid_store'; end if;
 update bytovka.members m set preferred_store = jsonb_build_object('id',selection->>'id','address',trim(selection->>'address'),'format',left(selection->>'format',30))
 from bytovka.devices d where d.member_id = m.id and d.user_id = auth.uid();
 if not found then raise exception 'membership_required'; end if;
end $$;

create function public.bytovka_check_recovery(code text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from bytovka.devices d join bytovka.members m on m.id = d.member_id
   where d.user_id = auth.uid() and length(code) = 48 and m.recovery_hash = extensions.digest(code,'sha256'))
$$;

create or replace function bytovka.backup_fields() returns text[]
language sql immutable set search_path = '' as $$
 select array['tasks','recipes','slots','stock','work','extra','approved','hidden','tz',
    'quietStart','quietEnd','weightBias','store','products','deliveries','excludedRecipes',
    'weekIncludedRecipes','collectionImports','collectionExisting','weekExcludedRecipes',
    'cartTransferred','cartConfirmed','finishedStock','cleanupAfterCooking']::text[]
$$;

revoke all on function public.bytovka_my_store(),public.bytovka_set_my_store(jsonb),public.bytovka_check_recovery(text) from public,anon;
grant execute on function public.bytovka_my_store(),public.bytovka_set_my_store(jsonb),public.bytovka_check_recovery(text) to authenticated;
notify pgrst,'reload schema';
commit;
