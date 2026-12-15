# Catalyst

*Artists are credited.* A personal art reference board, mostly artworks saved from X. Anyone can browse it, only the owner can add or edit, and every piece is credited and linked back to its artist.

**Live:** https://catalyst-inspo.vercel.app

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind) · Supabase (Postgres, Auth) · Cloudflare R2 + a Worker for images · Vercel

## Features

**For everyone**
- Category tabs (Main, Art, Studies, Sketches, Colour, Background, Frames, Memes), plus **All**
- **Artists** tab: a searchable card per artist, each opening a page with all their artworks. Artworks with no known artist (e.g. reposts) go under **Uncredited**
- Click an artwork for a larger view with the artist, links to the original post and the artist's profile, and **More by this artist**
- Thumbnail size control, and a **columns** (same width) or **rows** (same height) layout
- Infinite scroll; the Artists tab remembers where you were when you come back

**For the owner (signed in)**
- **Add** (`/add`): paste an X link or any page with an image, paste an image with Ctrl+V, or drop files. The artist, images and tags are filled in automatically, then you check and save
- Sort artworks into one or more categories; **Unsorted** shows the ones in none
- **Hide** artworks from the public (**Hidden** tab), with a toggle to only show them on that tab
- **Park** artworks you're unsure about (**Parked** tab); they can only be removed permanently from there
- **Pin to top** so an artwork stays above newer ones
- **Use as cover**: pick up to 3 artworks for an artist's card (otherwise their latest are shown)
- **Edit details**: artist name, handle and profile link, title, description, notes, original post link and tags. Fix an artist everywhere, credit only one artwork to someone else, or leave the artist empty to mark it Uncredited

## Setup

### 1. Create a Supabase project
1. Sign up at [supabase.com](https://supabase.com) and create a new project (free tier is fine).
2. **SQL Editor → New query**: paste all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates the tables, the access rules and the `pins` storage bucket. Run the whole file only once: its access rules fail if they already exist. When the schema changes later, run only the new statements (e.g. an `alter table … add column if not exists …`).
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Nobody else can create an account.
4. **Authentication → Users → Add user → Create new user**: create your account with email and password (tick "Auto confirm").

### 2. Make yourself the owner
In the SQL Editor, run this with your email:

```sql
insert into public.app_owner (user_id)
select id from auth.users where email = 'you@example.com';
```

Only the user in `app_owner` can write. Everyone else, signed in or not, can only read, and never sees hidden or parked artworks.

### 3. Connect the app
```bash
cp .env.example .env.local
```
Fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from **Project Settings → API**. Both are safe to expose in the browser because the access rules protect the data.

### 4. Images in Cloudflare R2 (optional, recommended)
Without this, images are kept in Supabase Storage, whose free tier is 1 GB.

1. In Cloudflare, create a private R2 bucket (e.g. `catalyst-pins`) and an R2 API token with read and write access to it.
2. Create a Worker, paste in [`cloudflare/image-worker.js`](cloudflare/image-worker.js), and add an R2 bucket binding named `IMAGES` to that bucket. The Worker only serves `originals/…` and `thumbs/…` files, so opening its bare address shows "Not found" by design.
3. In `.env.local`, set `NEXT_PUBLIC_IMAGE_BASE_URL` (the Worker's address) and the `R2_*` values. Set all of them or none.

Uploads from the computer still pass through the `pins` Supabase bucket briefly, then are moved to R2 and removed.

### 5. Run it
```bash
npm run dev
```
Open http://localhost:3000 and sign in at `/login`.

> Don't run `npm run build` while `npm run dev` is running: they share the `.next` folder. If the dev server breaks ("Jest worker encountered child process exceptions"), stop it, delete `.next` and start it again.

## Scripts (run on your own computer only)
These need `SUPABASE_SECRET_KEY` and the `SUPABASE_S3_*` values in `.env.local`. Never add those to Vercel.

| Command | What it does |
|---|---|
| `node scripts/move-to-r2.mjs` | Backs up every image from Supabase Storage to `../catalyst-backup`, copies them to R2, and saves the database tables as JSON. Never deletes; safe to re-run. `--limit 20` to try a few, `--check` to only compare |
| `node scripts/clear-supabase.mjs` | Dry run: lists Supabase image copies that are safely in R2 and the backup. Add `--delete` to remove them |

## Project layout
| Path | What |
|---|---|
| `supabase/schema.sql` | Tables (artists, pins, tags, boards), access rules, storage bucket |
| `cloudflare/image-worker.js` | Read-only Worker that serves images from R2 |
| `scripts/` | Backup, move-to-R2 and clean-up scripts |
| `src/proxy.ts` | Refreshes the login session on each request (Next 16's replacement for middleware) |
| `src/lib/supabase/` | Supabase clients for server, browser and proxy |
| `src/lib/auth.ts` | `getUser()` and `isOwner()` |
| `src/lib/categories.ts` | The category tabs (each also needs a row in `boards`) |
| `src/lib/extract/` | URL → artist, images, tags (`twitter.ts`, `generic.ts`, SSRF-safe fetch) |
| `src/lib/pins/` | Loading, saving and editing artworks; image storage (Supabase or R2) |
| `src/app/` | Pages: categories, `all`, `unsorted`, `hidden`, `parked`, `artists`, `add`, `login` |
| `src/app/api/` | `extract` (link → details), `pins` (save), `pins/[id]` (update, delete); owner only |
| `src/components/pin-board.tsx` | Board layouts, the artwork view and its owner controls |
| `src/components/artist-list.tsx` | Artists tab cards and search |

## How X links are read
X links try X's embed (syndication) endpoint first, then FxTwitter, then just the handle from the URL, so credit is never lost. Other sites use JSON-LD and Open Graph tags. Both X sources are unofficial and may change; if images can't be fetched, the credit is still filled in and you can drop the image file in.

## Roadmap
1. ~~Setup, schema, access rules, X extractor~~
2. ~~Save flow: paste/drop/URL → preview → save with thumbnail~~
3. ~~Artist pages, categories, hiding, parking, pinning, editing~~
4. ~~Images on Cloudflare R2~~
5. Browser extension: "Save to Catalyst" button on X posts
6. Tag filters and search across artworks
7. AI tag suggestions for untagged sketches

## Deploying
Push to GitHub, import the repo in [Vercel](https://vercel.com), and add these env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and if using R2, `NEXT_PUBLIC_IMAGE_BASE_URL` and the `R2_*` values. Then deploy.
