begin;
create table bytovka.author_collection (
  singleton boolean primary key check (singleton),
  recipes jsonb not null
);
alter table bytovka.author_collection enable row level security;
-- Copy only the approved edition. Never source later collections from member profiles.
insert into bytovka.author_collection
select true,preset->'recipes' from bytovka.personal_profiles
where md5((preset->'recipes')::text)='c7db6561d96ef41f3804a532f87abbaf' limit 1;

create or replace function public.bytovka_personal() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('lactoseFree',coalesce(p.lactose_free,false),
   'bankOwner',coalesce(p.bank_owner,false),'showPreset',coalesce(p.show_preset,true),
   'legacyCollection',exists(select 1 from bytovka.members me join bytovka.members owner on owner.home_id=me.home_id
     join bytovka.personal_profiles old on old.member_id=owner.id
     where me.id=d.member_id and md5((old.preset->'recipes')::text)='c7db6561d96ef41f3804a532f87abbaf'),
   'preset',(select jsonb_build_object('title','Авторская подборка','recipes',a.recipes) from bytovka.author_collection a))
 from bytovka.devices d left join bytovka.personal_profiles p on p.member_id=d.member_id
 where d.user_id=auth.uid()
$$;
create or replace function public.bytovka_set_preset_visibility(enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare person uuid;
begin
 select member_id into strict person from bytovka.devices where user_id=auth.uid();
 insert into bytovka.personal_profiles(member_id,show_preset) values(person,enabled)
 on conflict (member_id) do update set show_preset=excluded.show_preset;
end $$;
create or replace function bytovka.backup_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['tasks','recipes','slots','stock','work','extra','approved','hidden','tz',
    'quietStart','quietEnd','weightBias','store','products','deliveries','excludedRecipes',
    'weekIncludedRecipes','collectionImports','collectionExisting','weekExcludedRecipes','cartTransferred','cartConfirmed']::text[]
$$;
notify pgrst,'reload schema';
commit;
