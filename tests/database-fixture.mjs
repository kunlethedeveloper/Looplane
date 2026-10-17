import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFile } from "node:fs/promises";

export const baseMigration = await readFile(
  new URL("../supabase/migrations/202609180001_looplane.sql", import.meta.url),
  "utf8",
);
export const emailMigration = await readFile(
  new URL(
    "../supabase/migrations/202610050001_email_beta.sql",
    import.meta.url,
  ),
  "utf8",
);
export const transferMigration = await readFile(
  new URL(
    "../supabase/migrations/202610060001_bank_transfer.sql",
    import.meta.url,
  ),
  "utf8",
);
export const freeBetaMigration = await readFile(
  new URL("../supabase/migrations/202610170001_free_beta.sql", import.meta.url),
  "utf8",
);
export async function database() {
  const db = new PGlite({ extensions: { pgcrypto } });
  // Only Supabase's managed auth schema and session claims are represented by a fixture.
  // Application migrations execute unchanged inside PostgreSQL WASM.
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid primary key,email text,phone text,email_confirmed_at timestamptz,phone_confirmed_at timestamptz,raw_user_meta_data jsonb);
    CREATE TABLE auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
  `);
  await db.exec(baseMigration);
  return db;
}
