# Public home page

`/` is the public front door. Visitors choose what they want to do, or who they are, before signing in. Signed-in staff skip it and go straight to their own dashboard.

## Goals

1. Send each visitor to the right sign-in in one click: patient portal or staff sign-in.
2. Explain in plain words what each role can do, so nobody needs to know the system first.
3. Show public, non-personal clinic information: names, addresses, opening hours and services.

## Page structure

| Section | Purpose | Links to |
|---|---|---|
| Top bar | Logo, anchor links, **Staff sign in**, **Book a visit** | `/login`, `/portal` |
| Hero | One-line promise, a clinician photo in a green shape and floating LifeCare cards | `/portal`, roles section |
| "What would you like to do?" | Intent chooser: Book a visit, Manage my appointments, I work at a clinic | `/portal`, `/portal`, roles section |
| Care we offer | Four photo cards for the main services | none |
| Choose how you use LifeCare | One card per role (Patient highlighted; Receptionist, Clinician, Clinic manager, Administrator), with three plain-language tasks each | `/portal`, `/login?as=reception`, `?as=provider`, `?as=manager`, `?as=admin` |
| Booking takes about a minute | Three steps for patients | `/portal` |
| For clinic teams | Photo, four plain-language points, staff sign-in | `/login`, roles section |
| Find a clinic near you | Live from `GET /api/v1/public/clinics`, each with a photo | none |
| Trust band | Privacy, no double bookings, reminders | none |
| Footer | Patient portal, staff sign-in, demo notice | `/portal`, `/login` |

## Behaviour

- `/login?as=<role>` pre-fills the matching demo account on the sign-in page.
- If the patient portal is switched off, the hero says that online booking is opening soon. The patient links still open `/portal`, which explains this.
- `GET /api/v1/public/clinics` needs no sign-in and returns only:
  - name
  - address
  - phone
  - grouped opening hours (for example `Mon-Fri 08:00-17:00`)
  - service names
  
  The response is cached for 5 minutes. The test is in `backend/tests/public.test.js`.

## Files

- `frontend/src/lifecare/pages/home/HomePage.js`
- `frontend/src/App.js` (the `HomeGate` route at `/`)
- `frontend/src/lifecare/pages/auth/LoginPage.js` (`?as=` pre-fill and back link)
- `backend/src/modules/public/public.routes.js`

## Photos

Free stock photos (Unsplash and Pexels licences) are stored in `frontend/public/images/home/`. Each one is resized and compressed to under 120 KB, and their sources are listed in `CREDITS.md`.

They illustrate services and clinics only. They are never paired with the fictional clinician names, so no real person is presented as a named LifeCare doctor.
