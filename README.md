# SharedLook

A field-update app for small trade contractors. Crew sends a voice note, photos
or a receipt from a job; Claude turns it into proposed changes; the owner
approves; the homeowner sees approved updates through a private link.

## Layout

| Folder | What it is |
| --- | --- |
| `web/` | React + Vite web app (phone-first). Talks to Supabase directly. Port 5173 |
| `api/` | Express API. Holds the secret keys. Port 8787 |
| `shared/` | Types and zod schemas used by both |
| `supabase/` | Database migrations (SQL files) |

## First-time setup

Needs **Node 26+** and npm.

```bash
npm install
```

Then create the two env files from their examples and fill in the values
(Supabase dashboard → Project Settings → API Keys):

```bash
cp web/.env.example web/.env
cp api/.env.example api/.env
```

The **secret** key goes only in `api/.env`. The web app only ever gets the
publishable key. Neither `.env` file is committed.

## Run

```bash
npm run dev
```

Starts both: the web app at http://localhost:5173 and the API at
http://localhost:8787 (check http://localhost:8787/health).

## Other scripts (run from the root)

| Command | What it does |
| --- | --- |
| `npm run build` | Build web and api for deployment |
| `npm run typecheck` | TypeScript check across all workspaces |
| `npm run lint` | ESLint across web and api |
| `npm test` | Run tests (Vitest, in api) |
| `npm run db:types` | Regenerate `shared/src/database.types.ts` from the linked Supabase project (run after every migration) |
