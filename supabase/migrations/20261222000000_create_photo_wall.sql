insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mural-fotos',
  'mural-fotos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.mural_fotos (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  created_at timestamptz not null default now()
);

alter table public.mural_fotos enable row level security;
revoke all on public.mural_fotos from anon, authenticated;
grant all on public.mural_fotos to service_role;