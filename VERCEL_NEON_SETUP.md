# Deploying TraceOS on Vercel with Neon Postgres & Neon Managed Auth

Guest Mode is the default: TraceOS works 100% locally in the browser without any backend configuration. Follow these dashboard steps to enable optional email/password accounts and cross-device delta save sync.

## 1. Create Neon Project & Enable Managed Auth (Neon Console)

1. Sign in to the **Neon Console** and create a new Postgres project (e.g. `traceos`).
2. Open **SQL Editor** in the left sidebar, paste the contents of `sql/schema.sql`, and click **Run** to create:
   - `user_profiles` (case-insensitive unique investigator handles)
   - `campaign_saves` (per-user, per-campaign delta saves with optimistic revision tracking)
   - `api_rate_limits` (fixed-window request throttling)
3. Open **Auth** in your Neon project sidebar and enable **Neon Auth** (Managed Better Auth):
   - Enable **Email & Password** sign-in.
   - Configure email/password reset links if desired in Auth settings.
   - Copy your **Auth URL** (e.g. `https://<endpoint>.neonauth.<region>.aws.neon.build/<db>/auth`).
   - Add your Vercel deployment domain (and `http://localhost:3000` for local testing) under **Trusted Origins**.

## 2. Configure Vercel Project & Environment Variables (Vercel Dashboard)

1. In the **Vercel Dashboard**, click **Add New... -> Project** and import this repository.
2. Build settings (auto-detected for Vite):
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Open **Project Settings -> Environment Variables** and add:

| Variable | Visibility | Value Source |
| :--- | :--- | :--- |
| `VITE_NEON_AUTH_URL` | Client + Server | Your Neon Auth URL (`.../auth`) |
| `NEON_AUTH_BASE_URL` | Server only | Same Neon Auth URL (`.../auth`) used for JWT `iss` verification |
| `NEON_AUTH_JWKS_URL` | Server only | Optional override; defaults to `${NEON_AUTH_BASE_URL}/.well-known/jwks.json` |
| `DATABASE_URL` | Server only | Neon pooled Postgres connection string from **Connection Details** |

4. Trigger a **Deploy** (or **Redeploy** if you added environment variables after the first deploy).

## 3. Architecture Summary

- **Guest Mode Default**: Players can investigate immediately with zero sign-up; progress persists in browser `localStorage`.
- **Managed Password Handling**: Sign-up, sign-in, password reset, and user deletion run directly through Neon Managed Better Auth (`@neondatabase/neon-js`); TraceOS stores zero passwords or password hashes.
- **Server-Side JWT & Ownership Enforcement**: Vercel Functions (`/api/profile`, `/api/saves`, `/api/account`) verify the `Authorization: Bearer <JWT>` signature via `jose` against Neon Auth JWKS and scope every query to `payload.sub`.
- **Conflict & Offline Resilience**: Offline edits queue locally in `localStorage`; signing in on first account creation offers to upload existing Guest progress, and diverged cloud/local revisions prompt the player to choose Keep Cloud or Upload Local.
