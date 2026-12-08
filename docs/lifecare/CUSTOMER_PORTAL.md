# Patient portal: Google sign-in, email verification and online booking

The portal is **off by default**. While it is off, every `/api/v1/customer/*` route returns 404, and `/portal` shows "not available yet". The design follows `CUSTOMER_PORTAL_PLAN.md`, except that verification uses an emailed 6-digit code, as the team decided.

## What phase 1 does

1. The customer opens `/portal` and signs in with **Google**. Google Identity Services runs in popup mode, with a one-time nonce stored in an httpOnly cookie.
2. The API verifies the Google ID token: signature, audience = `GOOGLE_CLIENT_ID`, expiry, nonce, and Google's `email_verified` flag. It then applies the optional allow-list and creates a `CustomerAccount`.
3. LifeCare emails a **6-digit code**. The code expires in 10 minutes and works once. Only an HMAC of the code is stored, never the code itself. Limits:
   - 5 wrong attempts per code;
   - at least 60 s between resends;
   - at most 5 codes per hour.
4. After a correct code, the customer chooses a short display name, a home clinic and a reminder preference, and accepts the privacy notice. This creates their `Patient` record (`PT-xxxx`) and links it to the account.
5. `/portal/home` shows the reference number, home clinic, reminder setting and the next appointment.

## Online booking (phase 2)

- **Booking (`/portal/book`):** the customer picks a clinic, service, day and optionally a clinician, then a free time. The free times come from the same slot engine as the front desk.
- **Same rules as the front desk:** booking runs the same booking service as the front desk.
  - An invalid time (closed, break, leave, past, outside the booking horizon) gives a 422 with the reason.
  - A time that someone else has just taken gives a 409, caught by the transaction and the unique slot lock.
- **Limit:** at most 3 upcoming appointments per customer.
- **My appointments (`/portal/appointments`):** upcoming and past appointments for the customer's own patient record only.
  - **Cancel** is allowed for upcoming bookings that are not yet checked in. The clinic's late-cancellation policy applies, and the reason is `PATIENT_REQUEST`.
  - Other people's appointments always return 404.
- **Audit and status history:** they show the actor as `Customer`, and staff see "Patient (online)" in the status history. Bookings carry the note "Booked online by the patient".

## Security boundaries

- Customers are a **separate principal**: collection `customeraccounts`, cookie `lc_cust` (path `/api/v1/customer`), secret `CUSTOMER_JWT_SECRET`.
- A customer session gets 401 on every staff route, and a staff session gets 401 on every customer route. Tests cover both.
- Every step is audited with `actorRole: "Customer"`:
  - `customer.signup`
  - `customer.login`
  - `customer.verify_email` (success and failure)
  - `customer.profile.create` and `customer.profile.update`
- No medical data. The real email address is **not** copied into the patient record.
- Verification emails are marked sensitive: after real delivery, the code is redacted from the stored email log.

## Settings (backend/.env or the Render dashboard)

| Variable | Needed | Notes |
|---|---|---|
| `CUSTOMER_PORTAL_ENABLED` | yes | Set to `true` to switch the portal on. If a required setting below is missing, the portal stays off and the server still starts (a warning is logged). |
| `GOOGLE_CLIENT_ID` | yes when enabled | Web client ID from Google Cloud (see below) |
| `CUSTOMER_JWT_SECRET` | yes when enabled | Long random string, different from `JWT_SECRET`. Render generates it. |
| `CUSTOMER_ALLOWED_EMAILS` | optional | Closed demo, for example `you@gmail.com,@yourteam.org` |
| `EMAIL_TRANSPORT` = `gmail`, `brevo` or `smtp`, with its keys | for real emails | Without a real transport, codes are only logged. In local development the code also appears on screen. Gmail setup: `DEPLOY_RENDER.md` section 6. |

## Google Cloud setup (one time)

1. Go to **console.cloud.google.com** and create a project, for example `LifeCare`.
2. Open **APIs & Services > OAuth consent screen**:
   - user type **External**;
   - app name `LifeCare`;
   - your support email;
   - scopes: only the defaults (`openid`, `email`, `profile`).
   
   While in **Testing** mode, add your demo Google accounts under **Test users**.
3. Open **APIs & Services > Credentials > Create credentials > OAuth client ID**:
   - type **Web application**;
   - **Authorised JavaScript origins:** `http://localhost:5173`, `http://localhost`, and your Render address, for example `https://lifecare.onrender.com`;
   - no redirect URIs are needed (popup mode).
4. Copy the **Client ID**, which ends in `.apps.googleusercontent.com`, into `GOOGLE_CLIENT_ID`. There is no client secret to store.

## Tests

- `backend/tests/customer.test.js` covers the full flow with Google mocked: rejections, codes, limits, profile, audit and isolation.
- `backend/tests/customer_disabled.test.js` covers the default "off" state.

## Not yet

- Account deletion and data export from the portal.
- Rescheduling online. For now, customers cancel and book again.
- A staff-side "self-registered" badge.
