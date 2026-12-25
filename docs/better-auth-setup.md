# Auth: what you still need to do

Better Auth is already set up and working with email and password. The only things left are yours.

## 1. Turn on Google sign-in (about 5 minutes)

1. Go to the Google Cloud console, create or pick a project, and open **APIs & Services**.
2. Set up the **OAuth consent screen**: app name and your support email. Leave it in **Testing** and add your own email (and your friend's) as **test users**. Only test users can sign in with Google until the app is verified.
3. Create credentials: **OAuth client ID**, application type **Web application**.
4. Authorized JavaScript origins: `http://localhost:3000`
5. Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google`
6. Copy the client ID and secret into `.env`:

   ```bash
   GOOGLE_CLIENT_ID="..."
   GOOGLE_CLIENT_SECRET="..."
   ```

7. Restart `npm run dev`.

The button on `/auth` says "Google sign-in isn't set up yet" until both values are set.

Google changes its console labels now and then. The three values that matter are the application type (Web), the origin, and the exact redirect path `/api/auth/callback/google`.

## 2. Turn on Cloudflare Turnstile (optional, about 5 minutes)

The bot check on email sign-in and sign-up is built in and stays off until you set keys.

1. In the Cloudflare dashboard open **Turnstile** and **Add widget**. Add your domains: `localhost` and your Vercel domain (for example `fern-lifeos.vercel.app`). Pick the **Managed** mode.
2. Copy the **site key** and **secret key** into `.env`, and set both (one without the other locks everyone out of email sign-in):

   ```bash
   NEXT_PUBLIC_TURNSTILE_SITE_KEY="..."
   TURNSTILE_SECRET_KEY="..."
   ```

3. Restart `npm run dev`. `/auth` shows the check, and the submit button stays disabled until it passes.
4. Add the same two variables in Vercel. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is baked in at build time, so redeploy after adding it.

For local testing without a real widget, Cloudflare publishes dummy keys: site key `1x00000000000000000000AA` (always passes) with secret `1x0000000000000000000000000000000AA`.

The check does not apply to "Continue with Google".

## 3. Click through it once

The server side is tested, but nobody has clicked through the screens in a browser yet. At http://localhost:3000/auth:

- Create an account with email and password. You should land on `/today`.
- Reload. You should still be signed in.
- Sign out. You should land on `/`, and `/today` should send you back to `/auth`.
- Sign in with Google (after step 1). A first-time Google user should land on `/today` with four lists in the sidebar.
- Sign out, then sign in with Google using the same email you signed up with by password. You should land on `/today` in the same account (same lists and data), and your password should still work afterwards.

Tell me anything that looks wrong.

## 4. Before you deploy to Vercel

1. Create the Neon project (neon.com). We use Neon only as the Postgres database. Auth stays our own Better Auth, so do not enable Neon Auth. In the project, open **Connect** and copy two connection strings for your database:
   - **Pooled** (the host contains `-pooler`): this is `DATABASE_URL`.
   - **Direct** (the same host without `-pooler`): this is `DIRECT_URL`, used only for migrations.

   Both should end with `?sslmode=require`. If the app fails to connect and the string contains `channel_binding=require`, delete that part.
2. Connect Neon to Vercel with the Neon integration. It adds the database variables for you, including `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct). Migrations use the direct one automatically, so you do **not** need to create `DIRECT_URL`. Leave the other variables it adds (`PG*`, `POSTGRES_*`, `AWS_*`, `NEON_*`) alone; the app doesn't use them.

   Then add these yourself, for every environment:
   - `BETTER_AUTH_SECRET`: a new secret for production, from `openssl rand -base64 32`.
   - `BETTER_AUTH_URL`: your deployed origin, for example `https://fern-lifeos.vercel.app`.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: same as local, or a separate production client.
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`: only if you turned on Turnstile in step 2.

   For project logos, add the four `R2_` settings as well. They are optional; without them projects show their first letter.
   - In Cloudflare, open Storage & databases > R2 and create two buckets, such as `fern-dev` and `fern-prod`. Keep public access off and do not pick a jurisdiction.
   - Under Account Details, press Manage next to API Tokens and create an account API token for each bucket, with Object Read & Write, limited to that bucket.
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`: the production bucket and its key for Production, and the other pair for Preview and your local `.env`.

   The build fails if `BETTER_AUTH_SECRET` or `BETTER_AUTH_URL` is missing.
3. In the Google console (your OAuth client), add your Vercel URL in both places. Use the exact address Vercel gives you, with `https://`:

   | Field | Value |
   |---|---|
   | Authorized JavaScript origins | `https://fern.vercel.app` |
   | Authorized redirect URIs | `https://fern.vercel.app/api/auth/callback/google` |

   Rules: the origin is the bare address, with no path and no trailing slash. The redirect URI is the full path, and it has to match character for character. Google does not accept wildcards, so each preview URL would need its own entry. Keep the `http://localhost:3000` entries too so local sign-in keeps working. Changes can take a few minutes to apply.

   The redirect URI is the one Google actually checks when someone signs in. If you get `redirect_uri_mismatch`, that field is the one to fix.
4. Migrations run by themselves. Vercel uses the `vercel-build` script in `package.json`, which runs `prisma migrate deploy` (using the direct connection) before `next build` on **production** deployments only. A failed migration fails the build, so the old version keeps serving. Preview deployments skip it, so they never touch your production database.

   To apply migrations by hand instead (for example the first time, before deploying), put the Neon direct string in `DIRECT_URL` in your local `.env`, run `npx prisma migrate deploy`, then switch it back.

Preview deployments have different URLs. Either give previews their own `BETTER_AUTH_URL` and Google redirect URI, or use email and password there.

## If someone forgets their password

There is no "forgot password" flow yet because there is no email provider. For now you reset it yourself, and a raw SQL update will not work. Ask me and I'll do it through Better Auth's own API and revoke their sessions.
