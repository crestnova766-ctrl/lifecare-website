# Deploying LifeCare on Render

LifeCare runs on Render as **one web service**. Express serves the API under `/api/v1` and the built React app from the same origin, so the httpOnly login cookie (`lc_token`, `SameSite=Lax`, `Secure`) stays first-party and no CORS setup is needed. The blueprint is `render.yaml` in the repository root.

## 1. Prepare MongoDB Atlas

1. Use the existing cluster and the database `lifecare` (already seeded). Never point Render at the `weHeal` database.
2. **Network access:** Render's free plan has no fixed outbound IP addresses. Atlas must therefore allow `0.0.0.0/0`.
   - **Security note:** with `0.0.0.0/0`, the database user's password is the only barrier. Use a long random password for the Render user. Rotate any password that was ever committed to git.
3. **Database user (recommended):** create a user that can only read and write `lifecare`, and use it in `MONGO_URI`.

## 2. Create the service

1. Sign in at render.com with the GitHub account that owns the repository, and allow Render to access `lifecare-website`.
2. Choose **New > Blueprint**, select the repository, and confirm. Render reads `render.yaml`.
3. When asked for the secret values, enter:

   | Variable | Value |
   |---|---|
   | `MONGO_URI` | `mongodb+srv://<user>:<password>@<cluster>/lifecare?retryWrites=true&w=majority` |
   | `CLIENT_URL` | The service URL, for example `https://lifecare.onrender.com` |

4. Render generates `JWT_SECRET` automatically. The other settings come from the blueprint:
   - `NODE_VERSION=22`
   - `NODE_ENV=production`
   - `WEB_DIR=../frontend/build`
   - `TRUST_PROXY=1`
   - `EMAIL_TRANSPORT=outbox`
5. The first deploy runs the build command: it builds the React app without source maps, then installs the API dependencies. After that, the start command `cd backend && node server.js` runs. The health check is `/api/v1/health`.

## 3. Check the deployment

- `https://<service>.onrender.com/api/v1/health` returns `"database":"connected"`.
- Signing in with `reception@lifecare.test` and the demo password opens the Today page.
- Reloading a deep link such as `/reception` still loads the app, which confirms the client-side routing fallback.

## 4. Known limits of the free plan

- **Sleep:** the service sleeps after about 15 minutes without traffic. The first request after that takes up to a minute while it wakes.
- **Background jobs:** the reminder (every minute) and no-show (every 5 minutes) jobs only run while the service is awake. For a demo, open the site a few minutes beforehand.
- **Email:** email stays simulated (the outbox in the database). Do not set `EMAIL_TRANSPORT=smtp` on a public demo.

## 5. Local equivalent

```bash
cd frontend && CI=false GENERATE_SOURCEMAP=false npx react-scripts build
cd ../backend && NODE_ENV=production WEB_DIR=../frontend/build TRUST_PROXY=1 PORT=5055 node server.js
```

Open `http://localhost:5055`. The `Secure` cookie works on localhost in Chrome and Edge.
