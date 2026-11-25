import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
// resolução "node" do tsconfig não enxerga o exports map; carrega os contribs pelo caminho
/* eslint-disable @typescript-eslint/no-var-requires */
const contrib = (n: string) => require(path.join(__dirname, '..', '..', 'node_modules', '@electric-sql', 'pglite', 'dist', 'contrib', `${n}.cjs`))[n];
const btree_gist = contrib('btree_gist');
const uuid_ossp = contrib('uuid_ossp');
const pgcrypto = contrib('pgcrypto');

// Postgres real em memória com o schema de produção (supabase-schema.sql, que já inclui a 0002).
export async function novoBanco(): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist, uuid_ossp, pgcrypto } });
  await db.exec(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  end $$;`);
  const schema = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'supabase-schema.sql'), 'utf8');
  await db.exec(schema);
  return db;
}

export const q = async <T = any>(db: PGlite, sql: string, params: any[] = []): Promise<T[]> =>
  (await db.query<T>(sql, params)).rows;
