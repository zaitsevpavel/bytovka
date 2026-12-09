import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('private offer visibility follows the member across devices and isolates other households', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select current_setting('request.jwt.claim.sub')::uuid
      $$;
      create schema bytovka;
      create table bytovka.devices(user_id uuid primary key, member_id uuid);
      create table bytovka.personal_profiles(member_id uuid primary key, lactose_free boolean, preset jsonb, bank_owner boolean);
      insert into bytovka.devices values
        (md5('first phone')::uuid, md5('first member')::uuid),
        (md5('second phone')::uuid, md5('first member')::uuid),
        (md5('other household')::uuid, md5('second member')::uuid);
      insert into bytovka.personal_profiles values (md5('first member')::uuid,true,'{"title":"Test"}',false);
    `)
    await db.exec(
      await readFile(
        new URL(
          '../supabase/migrations/202612100001_preset_visibility.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.exec('set role authenticated')
    const as = (name) =>
      db.query("select set_config('request.jwt.claim.sub', md5($1), false)", [
        name,
      ])
    const profile = async () =>
      (await db.query('select public.bytovka_personal() as p')).rows[0].p
    await as('first phone')
    assert.equal((await profile()).showPreset, true)
    await db.exec('select public.bytovka_set_preset_visibility(false)')
    await as('second phone')
    assert.equal((await profile()).showPreset, false)
    await db.exec('select public.bytovka_set_preset_visibility(true)')
    await as('other household')
    assert.equal((await profile()).preset, null)
    await assert.rejects(
      db.exec('select public.bytovka_set_preset_visibility(false)'),
      /preset_unavailable/,
    )
    await as('first phone')
    assert.deepEqual((await profile()).preset, { title: 'Test' })
    assert.equal((await profile()).showPreset, true)
    await db.exec(`reset role;
      create table bytovka.members(id uuid primary key,home_id uuid);
      insert into bytovka.members values(md5('first member')::uuid,md5('home1')::uuid),(md5('second member')::uuid,md5('home2')::uuid);`)
    await db.exec(
      await readFile(
        new URL(
          '../supabase/migrations/202612100002_author_collection.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    assert.equal(
      (await db.query('select * from bytovka.author_collection')).rows.length,
      0,
    )
    await db.exec(
      `insert into bytovka.author_collection values(true,'[{"id":"published"}]'); set role authenticated;`,
    )
    await as('other household')
    assert.deepEqual((await profile()).preset.recipes, [{ id: 'published' }])
    assert.equal((await profile()).bankOwner, false)
    await db.exec('select public.bytovka_set_preset_visibility(false)')
    assert.equal((await profile()).showPreset, false)
    await as('first phone')
    assert.equal((await profile()).showPreset, true)
    await db.exec('set role anon')
    await assert.rejects(
      db.exec('select public.bytovka_set_preset_visibility(false)'),
      /permission denied/,
    )
  } finally {
    await db.close()
  }
})
