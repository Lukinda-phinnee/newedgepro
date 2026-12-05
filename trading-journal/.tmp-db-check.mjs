import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const sql = neon(url);

const tables = await sql`
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name like 'note%'
  order by table_name
`;
console.log("tables:", tables.map((t) => t.table_name));

const cols = await sql`
  select column_name, data_type from information_schema.columns
  where table_name = 'note_workspaces' order by ordinal_position
`;
console.log("note_workspaces columns:", cols);

const counts = await sql`
  select
    (select count(*)::int from note_workspaces) as workspaces,
    (select count(*)::int from note_documents) as documents
`;
console.log("counts:", counts[0]);

const rows = await sql`
  select id, user_id, title, created_at, updated_at from note_workspaces order by created_at desc limit 10
`;
console.log("sample:", rows);

const users = await sql`select count(*)::int as n from users`;
console.log("users table:", users[0]).catch?.(() => {});
