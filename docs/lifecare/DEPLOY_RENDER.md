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
- **Email:** the free plan blocks SMTP ports (25, 465, 587), so `EMAIL_TRANSPORT=smtp` cannot work there. Use `gmail` (section 6) or `brevo`; both send over HTTPS.

## 5. Local equivalent

```bash
cd frontend && CI=false GENERATE_SOURCEMAP=false npx react-scripts build
cd ../backend && NODE_ENV=production WEB_DIR=../frontend/build TRUST_PROXY=1 PORT=5055 node server.js
```

Open `http://localhost:5055`. The `Secure` cookie works on localhost in Chrome and Edge.

## 6. Real email with Gmail (free, no own domain needed)

LifeCare can send from one Gmail account through the Gmail API. The emails come from that Gmail address, and the patient sees them in their normal inbox. A personal Gmail account can send about 500 emails a day.

### 6.1 Google Cloud (one time)

Use the same Google Cloud project as the patient sign-in, and sign in to the console with the Gmail account that will send the emails.

1. Go to **APIs & Services > Library**, search for **Gmail API**, and click **Enable**.
2. Go to **Google Auth Platform > Audience** and click **Publish app**, so that the status shows **In production**.
   - While the app is in **Testing**, Google cancels the refresh token after 7 days and email stops.
   - Publishing also lets any Google account use the patient sign-in. To keep the portal invite-only, set `CUSTOMER_ALLOWED_EMAILS`.
3. Go to **Google Auth Platform > Clients > Create client**:
   - application type **Web application**, name `LifeCare mail`;
   - under **Authorised redirect URIs**, add `https://developers.google.com/oauthplayground`;
   - click **Create**, then copy the **Client ID** and the **Client secret**. Keep the secret private.

### 6.2 Get the refresh token

1. Open `https://developers.google.com/oauthplayground`.
2. Click the gear icon at the top right, tick **Use your own OAuth credentials**, and paste the client ID and client secret.
3. In the box under the API list on the left, type `https://www.googleapis.com/auth/gmail.send` and click **Authorize APIs**.
4. Sign in with the sending Gmail account. Google shows **"Google hasn't verified this app"**: click **Advanced**, then **Go to LifeCare (unsafe)**, then **Continue**. This warning is expected for your own unverified app.
5. Click **Exchange authorization code for tokens** and copy the **Refresh token**.

### 6.3 Render

In the service's **Environment** page, set:

| Key | Value |
|---|---|
| `EMAIL_TRANSPORT` | `gmail` |
| `GMAIL_CLIENT_ID` | the client ID |
| `GMAIL_CLIENT_SECRET` | the client secret |
| `GMAIL_REFRESH_TOKEN` | the refresh token |
| `EMAIL_FROM` | `LifeCare <the-sending-address@gmail.com>` (the same Gmail account) |

Save. After the restart, the admin **Notifications > Email delivery** tab shows "Real email (Gmail account)". Send a test email from there.

### 6.4 Good to know

- The refresh token stops working if you change the Gmail password, remove the app under **Google Account > Security > Third-party connections**, or do not use it for 6 months. The Email log then shows `Gmail sign-in 400: ... expired or revoked`. Repeat 6.2 to get a new token.
- Never commit these values. They belong only in the Render dashboard or in the local `backend/.env`.
