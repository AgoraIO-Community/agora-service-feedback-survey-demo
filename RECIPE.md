# Agora Service Feedback Survey Demo

## 1. Overview

The Sandbox questionnaire pins each draft to a published version. The browser and scoped voice tools save individual answers, skips and a separate follow-up choice. Review and confirm the current revision to create one immutable response and receipt. No callback is scheduled.

## 2. Try the Demo

Run the app using [local setup](README.md#run-it). Choose `Start voice survey`, allow microphone access and try:

- My support issue was resolved, but I had to wait a long time.
- Change my rating from three to four. Skip the improvement question. I decline follow-up.

Review the answers and confirm submission. The questionnaire switches to your Sandbox receipt with your rating, follow-up choice and answers. End the call when ready. Reloading the same tab restores the receipt.

## 3. Architecture & Tech Stack

RTC carries audio and RTM carries captions. Both the browser and voice tool routes share the SQLite response store.

Next.js 16, React 19, TypeScript, agora-agents, Agora RTC/RTM and the adopted agent-ui components provide the existing voice lifecycle.

## 4. Prerequisites & Configuration

Use Node.js 24, pnpm 9.15.9 and an Agora project with RTC, Signaling and Conversational AI. Configure `env.local.example` in `.env.local`.

| Variable | Required | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | Yes | Public; build and runtime |
| `NEXT_AGORA_APP_CERTIFICATE` | Yes | Server runtime only |

The default managed pipeline needs no vendor key. Use Node.js 24 with a writable persistent volume for a single instance. Set `SURVEY_DB_PATH` to the SQLite file (default `.scenario-data/survey.sqlite`). An ephemeral or multi-instance deployment needs shared durable storage before enabling submissions. Set `SURVEY_TOOL_ORIGIN` to the public HTTPS origin serving this same backend to enable hosted voice writes. Without it, callers can fill in the on-screen questionnaire while speaking.

For RTM change notifications, set `AGORA_CUSTOMER_ID` and `AGORA_CUSTOMER_SECRET` only on the server. Tool-enabled sessions without these credentials synchronize on completed turns. A failed notification cannot undo a saved response. Reopen the questionnaire to recover a missed update.

For managed deployments, configure a dedicated server-only `SURVEY_REPORT_TOKEN`, open **Inspector → Survey reports** and enter the report key. Export the selected aggregate counts as CSV only after checking that small groups cannot identify respondents.

## 5. Quick Start

~~~bash
pnpm install --frozen-lockfile
pnpm run doctor
pnpm run dev
~~~

Create .env.local from env.local.example only when absent, fill the two required values, and open http://localhost:3000. Keep existing credentials when reusing a checkout.

## 6. How It Works

The Sandbox questionnaire pins each draft to a published version. The browser and scoped voice tools save individual answers, skips and a separate follow-up choice. Review and confirm the current revision to create one immutable response and receipt. No callback is scheduled.

See [current capabilities](README.md#what-you-can-do) for the conversation boundary and [verification guidance](AGENTS.md#verification-and-maintenance) for checks.

Each session ends automatically after 10 minutes; choose Start again to continue.

## 7. Customize for Your Business

Edit lib/agent-config.ts for the role, workflow, greeting and static public reference material. Edit lib/presentation.ts for the scenario entry and visible identity. Keep lib/runtime-profile.ts aligned with the invite route. The seeded questionnaire lives in lib/survey-definition.json.

## 8. Deployment & Validation

Follow [deployment instructions](README.md#deployment). Run pnpm run verify; run pnpm run verify:docker separately when checking the container. Supply the public App ID at build and runtime and keep the App Certificate server-only.

Mocked startup and build checks do not establish real speech quality or hosted connectivity. Verify actual two-way speech, transcript, interruptions, error handling and clean stop with real project credentials.

## Usage FAQ

Choose FAQ in the header to read scenario-specific usage answers in a right-side drawer. It is available before starting a conversation and does not start a session.

## Live demo storage and voice updates

Use `SURVEY_MODE=live` for signed 24-hour browser scopes with isolated reports, sample aggregates, CSV and per-visitor reset. The default managed mode requires a report key. Set both `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for a dedicated hosted database. Otherwise use local libSQL outside Vercel. Expiry checks apply immediately. Cleanup runs on access and can also run via `GET /api/survey/cleanup` with a `CRON_SECRET` bearer token.

Open **Inspector → Survey reports** for aggregate counts. In live mode, use **Include sample data** to add examples to Version 1 and compare with simulated Version 0. CSV follows the selected scope. End the call before resetting the demo. A conflicting readback invalidates the current confirmation. Ask for another review before submitting.

A new voice call replaces the previous ticket for its draft. Reviews and submissions use the revision and review recorded on the ticket. RTM notifications carry no answers. Local single-process deployments without RTM publishing use a draft-scoped change stream. Completed turns and reconnection reconcile state without periodic reads.
