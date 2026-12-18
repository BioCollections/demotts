# Talent Testing Service / iKnowMyStatus: demo

A demo copy of the rebuilt Talent Testing Service (TTS) and iKnowMyStatus (IKMS)
public sites. **It has no database and talks to no outside service.** Every
person, order, result and payment in it is invented, lives in memory, and starts
over whenever the backend restarts.

- `backend/`: NestJS API. `src/demo-env.ts` runs before anything else and pins
  every data source to the sample files (`backend/dev-*.json`): accounts, orders,
  dashboards, billing, producers, questionnaires. Payments use a fake provider
  (no money moves); mail and text messages are only logged. The SQL Server
  client is not included at all, and no `.env` file is ever read.
- `frontend/`: Next.js. One codebase, built once per site with
  `NEXT_PUBLIC_BRAND=tts` or `ikms`. Browsers only call `/api/*` on their own
  site; `src/proxy.ts` forwards those calls to the backend at `API_INTERNAL_URL`.

## Demo logins

Every account's password is `demo1234`.

| Email                   | Kind              | Sites     |
| ----------------------- | ----------------- | --------- |
| `talent@example.test`   | Talent            | TTS, IKMS |
| `member@example.test`   | Talent (member)   | TTS, IKMS |
| `modified@example.test` | Talent            | TTS, IKMS |
| `nomhq@example.test`    | Talent            | TTS, IKMS |
| `pending@example.test`  | Talent (inactive) | TTS, IKMS |
| `producer@example.test` | Producer/Agent    | TTS       |
| `facility@example.test` | Draw facility     | TTS       |

On the order and billing pages the fake payment provider lets you pick whether
a card approves, declines or is held for review.

## Sign up

Talent sign-up (`/signup`, TTS only) works on sample data: the new account is
activated, signed in, and gets an empty dashboard (no questionnaire, ID or
results yet). It lasts until the backend restarts. Sign-ups are refused for an
email already in use, or the same name and date of birth twice.

- Countries: United States and Canada. Titles, languages and agencies are
  fixed sample lists (`backend/src/auth/sample-signup.ts`).
- The postal lookup knows a few codes and fills in the city and state:
  `33101` Miami, `33301` Fort Lauderdale, `33602` Tampa, `32801` Orlando,
  `90001` Los Angeles, `91324` Northridge, `89101` Las Vegas, `10001` New York;
  Canada `M5V` Toronto, `H2X` Montreal, `V6B` Vancouver. For any other code,
  type the city and pick the state or province.

## Run it locally

```sh
# backend (port 3020)
cd backend
npm ci
npm run build
node dist/main

# frontend, one per site (TTS on 3021, IKMS on 3022)
cd frontend
npm ci
npm run dev:tts
npm run dev:ikms
```

Or with Docker: `docker compose up --build`.

## Settings

The backend reads only these, from the environment:

| Setting        | Default                 | Meaning                                                        |
| -------------- | ----------------------- | -------------------------------------------------------------- |
| `PORT`         | `3020`                  | Port the API listens on                                        |
| `TTS_ORIGINS`  | `http://localhost:3021` | Where the TTS site is served; sign-ins from elsewhere are refused |
| `IKMS_ORIGINS` | `http://localhost:3022` | Same for the IKMS site                                         |
| `TRUST_PROXY`  | private ranges          | Proxies whose `X-Forwarded-For` is believed                    |

Each frontend needs `NEXT_PUBLIC_BRAND` (`tts` or `ikms`) and `API_INTERNAL_URL`
(the backend's URL).

## Hosting: backend on Render, sites on Vercel

The backend has to stay running (the sample data and sign-in sessions live in
its memory), so it goes on Render; each site is a Vercel project.

1. **Backend (Render).** New > Blueprint, pick this repository; `render.yaml`
   creates the `tts-demo-backend` web service (free plan). Set `TTS_ORIGINS` and
   `IKMS_ORIGINS` to the two Vercel URLs from step 2 once you have them.
2. **Sites (Vercel).** Import this repository twice, once per site:
   - Root Directory: `frontend`
   - Environment variables: `NEXT_PUBLIC_BRAND` (`tts` or `ikms`),
     `NEXT_DIST_DIR` = `.next`, and `API_INTERNAL_URL` = the Render service's URL.
3. Put the Vercel URLs into the backend's `TTS_ORIGINS` / `IKMS_ORIGINS` and
   let Render redeploy.

Render's free plan sleeps after about 15 minutes without traffic; the first
request after that takes up to a minute while it wakes, and the sample data
starts over.
