# Notifications and email

LifeCare tells staff about events on two channels: **in-app** (the bell in the top bar and the Notifications page) and **email**. Patients never receive real messages. Their confirmations are stored in the email log as `simulated`.

## Who is told what (defaults)

Admins change these defaults in **Administration > Notifications > Routing by role**. Each user can turn routed channels off for themselves in **My profile > Notifications**. Account and security emails go to the account owner and cannot be turned off.

| Event | Admin | Clinic manager | Receptionist | Provider | Account owner |
|---|---|---|---|---|---|
| New staff account | in-app | - | - | - | welcome email (set-password link) |
| Role or clinic access changed / account deactivated or reactivated | - | - | - | - | in-app + email |
| Password reset link / password changed / reset by admin | - | - | - | - | in-app + email |
| Account locked (5 failed sign-ins) | in-app + email | - | - | - | in-app + email |
| Appointment booked / rescheduled | - | off | off | in-app + email | patient: simulated |
| Appointment cancelled | - | in-app | off | in-app + email | patient: simulated |
| Appointments need reassignment (roster or leave change) | - | in-app + email | in-app + email | in-app | - |
| No-show recorded | - | in-app | off | - | - |
| Unmet request recorded | off | in-app | - | - | - |
| Reminders failed (per clinic, per run) | - | in-app + email | in-app | - | - |
| Leave or blocked time changed | - | in-app | - | in-app + email | - |
| Policy settings changed | in-app | in-app + email | - | - | - |

`-` means the role cannot receive the event. `off` means it can, but the default is off.

Rules that always apply:
- Recipients are limited to the clinics of the event. Admins cover all clinics.
- Provider events go only to the user linked to that provider.
- The person who made the change is not notified, except for emails to their own account.
- Batch events send one notification per clinic, never one per appointment.

## Email delivery

| `EMAIL_TRANSPORT` | What happens |
|---|---|
| `outbox` (default) | Emails are stored in the email log with status `logged`. Nothing leaves the server. In development the password reset link is also shown on the forgot-password screen. |
| `smtp` | Staff emails are queued and sent through `SMTP_*`. Failures are retried after 1, 5 and 15 minutes (3 attempts), then marked `failed`. Admins can retry them from the email log. |

Statuses: `queued`, `sent`, `failed`, `logged` (outbox), `simulated` (patient, never sent), `skipped` (no address, or a reserved demo domain such as `@lifecare.test` with no redirect).

### Turn on real email (Gmail example)

1. In the Google account, turn on 2-Step Verification, then create an **App password** (Google Account > Security > App passwords).
2. In `backend/.env` set:
   ```
   EMAIL_TRANSPORT=smtp
   EMAIL_FROM="LifeCare <your.address@gmail.com>"
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_USER=your.address@gmail.com
   SMTP_PASS=<the 16-character app password>
   EMAIL_REDIRECT_TO=your.address@gmail.com   # demo only: the @lifecare.test accounts cannot receive mail
   ```
3. Restart the API: `bash scripts/stop-lifecare.sh && bash scripts/start-lifecare.sh`.
4. Go to **Administration > Notifications > Email delivery** and click **Send test email**.

For testing without a real mailbox, use a Mailtrap **sandbox** inbox (`SMTP_HOST=sandbox.smtp.mailtrap.io`, `SMTP_PORT=2525`), which catches every message.

## Safety
- Passwords are never emailed. New accounts get a single-use set-password link that expires after 72 hours, and reset links expire after 30 minutes.
- Once delivered, credential links are removed from the stored copy. In production outbox mode they are never stored.
- The patient guard sits inside the email service (`deliverEmail`), so no caller can send patient mail.
- The email log and routing are Admin only. Each user can only read and mark their own notifications.

## API
See `CONTRACT.md`, "Addendum 2026-11-20 ... A. Notifications and email". Code: `backend/src/services/{notificationCatalog,notifications,notificationEvents,email}.js`, `backend/src/modules/notifications/notifications.routes.js` and `backend/src/jobs/emailJob.js`. Tests are in `backend/tests/notifications.test.js`.
