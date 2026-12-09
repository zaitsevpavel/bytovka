import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFile, readdir } from 'node:fs/promises'

// The browser exercises the shipped RPCs in an isolated database. Only authentication
// and HTTP transport are simulated. No live accounts or household data are used.
export async function localHome() {
  const db = new PGlite({ extensions: { pgcrypto } })
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema extensions; create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      grant usage on schema auth to authenticated;`)
    const dir = new URL('../../supabase/migrations/', import.meta.url)
    for (const file of (await readdir(dir))
      .filter((n) => n.endsWith('.sql'))
      .sort())
      await db.exec(await readFile(new URL(file, dir), 'utf8'))
    return db
  } catch (e) {
    await db.close()
    throw e
  }
}
