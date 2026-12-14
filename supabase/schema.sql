-- Catalyst database schema
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Model: anyone can READ public content; only the owner (you) can WRITE.

-- ---------------------------------------------------------------------------
-- Owner
-- ---------------------------------------------------------------------------
-- Holds the single user id allowed to edit. Fill it in after creating your
-- account (see README "Make yourself the owner").
create table if not exists public.app_owner (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.app_owner enable row level security;
-- No policies on app_owner: it is only read through is_owner() below.

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_owner where user_id = auth.uid());
$$;

grant execute on function public.is_owner() to anon, authenticated;

-- Keeps updated_at current on every UPDATE.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Artists
-- ---------------------------------------------------------------------------
create table if not exists public.artists (
  id               uuid primary key default gen_random_uuid(),
  platform         text not null default 'x',      -- 'x', 'artstation', 'other', ...
  platform_user_id text,                            -- stable id (X user id_str): survives handle changes
  handle           text,                            -- current @handle, may change
  display_name     text,
  profile_url      text,
  avatar_url       text,
  notes            text,                            -- your notes on the artist
  hidden           boolean not null default false,  -- keep for private study, hide from public
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (platform, platform_user_id)
);

create index if not exists artists_handle_idx on public.artists (platform, lower(handle));

create or replace trigger artists_touch before update on public.artists
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Pins (one row per saved image; a 4-image tweet can become up to 4 pins)
-- ---------------------------------------------------------------------------
create table if not exists public.pins (
  id                 uuid primary key default gen_random_uuid(),
  artist_id          uuid references public.artists (id) on delete set null,

  -- where it came from
  source_url         text,                          -- link back to the original post
  source_platform    text,                          -- 'x', 'artstation', 'web', 'upload'
  source_post_id     text,                          -- tweet id etc.
  image_index        smallint not null default 0,   -- which image of a multi-image post
  original_image_url text,                          -- e.g. pbs.twimg.com/...?name=orig

  -- our stored copy (Supabase Storage bucket "pins")
  storage_path       text not null,
  thumb_path         text,
  width              integer,
  height             integer,

  -- content
  title              text,
  post_text          text,                          -- tweet text: artists often describe process here
  notes              text,                          -- what you want to learn from it
  posted_at          timestamptz,

  -- state
  in_inbox           boolean not null default true, -- "Inspo inbox": saved but not sorted yet
  hidden             boolean not null default false,
  parked             boolean not null default false,-- set aside on the Parked tab; hidden from public
  pinned_at          timestamptz,                   -- set = shown first on every board it's on
  cover_at           timestamptz,                   -- set = one of its artist's (up to 3) card covers
  source_deleted     boolean not null default false,-- original post gone; our copy + credit remain

  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  unique (source_platform, source_post_id, image_index)
);

create index if not exists pins_created_idx on public.pins (created_at desc);
create index if not exists pins_artist_idx  on public.pins (artist_id);

create or replace trigger pins_touch before update on public.pins
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Tags
-- ---------------------------------------------------------------------------
create table if not exists public.tags (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,                  -- store lowercase, e.g. 'gesture', 'rim lighting'
  created_at timestamptz not null default now()
);

create table if not exists public.pin_tags (
  pin_id uuid not null references public.pins (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  origin text not null default 'manual'
    check (origin in ('manual', 'source', 'ai')),   -- who added it: you, the source site, or AI
  primary key (pin_id, tag_id)
);

create index if not exists pin_tags_tag_idx on public.pin_tags (tag_id);

-- ---------------------------------------------------------------------------
-- Boards
-- ---------------------------------------------------------------------------
create table if not exists public.boards (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  slug         text not null unique,
  description  text,
  is_public    boolean not null default false,       -- private by default
  cover_pin_id uuid references public.pins (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create or replace trigger boards_touch before update on public.boards
  for each row execute function public.touch_updated_at();

create table if not exists public.board_pins (
  board_id uuid not null references public.boards (id) on delete cascade,
  pin_id   uuid not null references public.pins (id) on delete cascade,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  primary key (board_id, pin_id)
);

create index if not exists board_pins_pin_idx on public.board_pins (pin_id);

-- ---------------------------------------------------------------------------
-- Row Level Security: public read (unless hidden), owner-only write
-- ---------------------------------------------------------------------------
alter table public.artists    enable row level security;
alter table public.pins       enable row level security;
alter table public.tags       enable row level security;
alter table public.pin_tags   enable row level security;
alter table public.boards     enable row level security;
alter table public.board_pins enable row level security;

-- Artists: visible unless hidden
create policy "artists: public read" on public.artists
  for select using (not hidden or public.is_owner());
create policy "artists: owner write" on public.artists
  for all using (public.is_owner()) with check (public.is_owner());

-- Pins: visible unless the pin is hidden or parked, or its artist is hidden
create policy "pins: public read" on public.pins
  for select using (
    public.is_owner()
    or (
      not hidden
      and not parked
      and (
        artist_id is null
        or exists (select 1 from public.artists a where a.id = artist_id and not a.hidden)
      )
    )
  );
create policy "pins: owner write" on public.pins
  for all using (public.is_owner()) with check (public.is_owner());

-- Tags: names are public
create policy "tags: public read" on public.tags
  for select using (true);
create policy "tags: owner write" on public.tags
  for all using (public.is_owner()) with check (public.is_owner());

-- Pin tags: visible when the pin is visible (the subquery is itself filtered by pin RLS)
create policy "pin_tags: public read" on public.pin_tags
  for select using (exists (select 1 from public.pins p where p.id = pin_id));
create policy "pin_tags: owner write" on public.pin_tags
  for all using (public.is_owner()) with check (public.is_owner());

-- Boards: public boards visible to everyone
create policy "boards: public read" on public.boards
  for select using (is_public or public.is_owner());
create policy "boards: owner write" on public.boards
  for all using (public.is_owner()) with check (public.is_owner());

create policy "board_pins: public read" on public.board_pins
  for select using (
    exists (select 1 from public.boards b where b.id = board_id)
    and exists (select 1 from public.pins p where p.id = pin_id)
  );
create policy "board_pins: owner write" on public.board_pins
  for all using (public.is_owner()) with check (public.is_owner());

-- ---------------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------------
-- Newer Supabase projects don't auto-grant tables created in SQL to the API
-- roles. Without these, every request fails with "permission denied" before
-- the RLS policies above are even checked. RLS still decides which rows each
-- role can actually read or change. app_owner gets no grants on purpose.
grant usage on schema public to anon, authenticated;
grant select on public.artists, public.pins, public.tags, public.pin_tags,
                public.boards, public.board_pins
  to anon, authenticated;
grant insert, update, delete on public.artists, public.pins, public.tags, public.pin_tags,
                                public.boards, public.board_pins
  to authenticated;

-- Read-only access for the backup script (scripts/move-to-r2.mjs), which uses
-- the project's secret key.
grant usage on schema public to service_role;
grant select on public.artists, public.pins, public.tags, public.pin_tags,
                public.boards, public.board_pins
  to service_role;

-- ---------------------------------------------------------------------------
-- Storage: bucket "pins" (public read, owner write)
-- ---------------------------------------------------------------------------
-- Files in a public bucket can be opened by anyone who has the exact URL.
-- Paths use random UUIDs so they can't be guessed, but a hidden pin's file is
-- not truly private. Switch to a private bucket + signed URLs if you need that.
insert into storage.buckets (id, name, public)
values ('pins', 'pins', true)
on conflict (id) do nothing;

create policy "pins bucket: owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pins' and public.is_owner());
create policy "pins bucket: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'pins' and public.is_owner());
create policy "pins bucket: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'pins' and public.is_owner());
-- Supabase only deletes files the user can also see, so the owner needs this
-- for deletes to work. The public still can't list the bucket.
create policy "pins bucket: owner select" on storage.objects
  for select to authenticated
  using (bucket_id = 'pins' and public.is_owner());

-- ---------------------------------------------------------------------------
-- Categories (top-bar pages). Slugs must match src/lib/categories.ts.
-- ---------------------------------------------------------------------------
insert into public.boards (name, slug, is_public) values
  ('Main',     'main',     true),
  ('Art',      'art',      true),
  ('Studies',  'studies',  true),
  ('Sketches', 'sketches', true),
  ('Colour',   'colour',   true),
  ('Background', 'background', true),
  ('Frames',   'frames',   true),
  ('Memes',    'memes',    true)
on conflict (slug) do nothing;
