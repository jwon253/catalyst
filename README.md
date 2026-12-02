# Catalyst

*Artists are credited.* A personal reference board: anyone can browse it, only the owner can add or edit, and every piece is credited and linked back to its artist.

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind) · Supabase (Postgres, Auth, Storage) · Vercel

## Setup

### 1. Create a Supabase project
1. Sign up at [supabase.com](https://supabase.com) and create a new project (free tier is fine).
2. **SQL Editor → New query**: paste all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates the tables, the access rules and the `pins` storage bucket.
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Nobody else can create an account.
4. **Authentication → Users → Add user → Create new user**: create your account with email and password (tick "Auto confirm").

### 2. Make yourself the owner
In the SQL Editor, run this with your email:

```sql
insert into public.app_owner (user_id)
select id from auth.users where email = 'you@example.com';
```

Only the user in `app_owner` can write. Everyone else, signed in or not, can only read.

### 3. Connect the app
```bash
cp .env.example .env.local
```
Fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from **Project Settings → API** (the anon key also works). Both are safe to expose in the browser because the access rules protect the data.

### 4. Run it
```bash
npm run dev
```
Open http://localhost:3000 and sign in at `/login`.

## Trying the extractor
While signed in, run this in the browser console on http://localhost:3000:

```js
await (await fetch("/api/extract", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ url: "https://x.com/<handle>/status/<id>" }),
})).json()
```

X/Twitter links try X's embed (syndication) endpoint first, then FxTwitter, then just the handle from the URL, so credit is never lost. Other sites use JSON-LD and Open Graph tags. Both X sources are unofficial and may change.

## Project layout
| Path | What |
|---|---|
| `supabase/schema.sql` | Tables (artists, pins, tags, boards), access rules, storage bucket |
| `src/proxy.ts` | Refreshes the login session on each request (Next 16's replacement for middleware) |
| `src/lib/supabase/` | Supabase clients for server, browser and proxy |
| `src/lib/auth.ts` | `getUser()` and `isOwner()` |
| `src/lib/extract/` | URL → artist, images, tags (`twitter.ts`, `generic.ts`, SSRF-safe fetch) |
| `src/app/api/extract/` | `POST /api/extract`, owner only |
| `src/components/pin-grid.tsx` | Masonry grid with artist credit |

## Roadmap
1. ~~Setup, schema, access rules, X extractor~~
2. Save flow: paste/drop/URL → preview (pick images, fix artist, tags) → copy to Storage + thumbnail
3. Browser extension: "Save to Catalyst" button on X posts
4. Artist pages, boards, tag filters, search
5. AI tag suggestions for untagged sketches

## Deploying
Push to GitHub, import the repo in [Vercel](https://vercel.com), add the two env vars, and deploy.
