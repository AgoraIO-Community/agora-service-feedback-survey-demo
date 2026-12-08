# Agora Service Feedback Survey Demo

## 1. Overview

Review and edit a versioned survey draft, distinguish skipped from unanswered items, choose follow-up permission separately, and submit one sandbox receipt after review.

## 2. Try the Demo

Run the app using [local setup](README.md#run-it). Choose `Start feedback survey`, allow microphone access and try:

- My support issue was resolved, but I had to wait a long time.
- Please summarize my feedback without saving it.

Rate from one to five or skip. Review answers and follow-up permission before submitting. Corrections advance the draft revision and invalidate stale submissions. A retry with the same confirmation returns the stored receipt.

## 3. Architecture & Tech Stack

The browser uses Agora RTC for audio and RTM for transcripts and Agent events. Next.js serves the sandbox workspace and starts and stops the managed Agent. Manual actions and configured HTTPS voice tools use the same SQLite store.

Next.js 16, React 19, TypeScript, agora-agents, Agora RTC/RTM and the adopted agent-ui components provide the existing voice lifecycle.

## 4. Prerequisites & Configuration

Use Node.js 24, pnpm 9.15.9 and an Agora project with RTC, Signaling and Conversational AI. Configure `env.local.example` in `.env.local`.

| Variable | Required | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | Yes | Public; build and runtime |
| `NEXT_AGORA_APP_CERTIFICATE` | Yes | Server runtime only |

For persistent sandbox records, run a single Next.js instance on Node.js 24 with a writable disk. SQLite defaults to `.scenario-data/`. Set `SCENARIO_DB_PATH` to a file on a persistent volume for Docker or a hosted server. Use Vercel for the voice preview or deploy the full sandbox on a persistent Node.js host. Manual edits work on localhost. To let the managed Agent use the same records, set `SCENARIO_TOOL_BASE_URL` to the trusted public HTTPS origin of that server and load the workspace before starting the voice session.

## 5. Quick Start

~~~bash
pnpm install --frozen-lockfile
pnpm run doctor
pnpm run dev
~~~

Create .env.local from env.local.example only when absent, fill the two required values, and open http://localhost:3000. Keep existing credentials when reusing a checkout.

## 6. How It Works

The start action requests a combined RTC/RTM token and starts the managed Agent. The configured HTTPS tool origin and browser workspace session enable the sandbox tool workflow.

See [current capabilities](README.md#what-you-can-do) for the conversation boundary and [verification guidance](AGENTS.md#verification-and-maintenance) for checks.

Each session ends automatically after 10 minutes; choose Start again to continue.

## 7. Customize for Your Business

Edit lib/agent-config.ts for the role, workflow, greeting and static public reference material. Edit lib/presentation.ts for the scenario entry and visible identity. Keep lib/runtime-profile.ts aligned with the invite route. Adapt the sandbox adapter separately when connecting a real provider.

## 8. Deployment & Validation

Follow [deployment instructions](README.md#deployment). Run pnpm run verify; run pnpm run verify:docker separately when checking the container. Supply the public App ID at build and runtime and keep the App Certificate server-only.

Mocked startup and build checks do not establish real speech quality or hosted connectivity. Verify actual two-way speech, transcript, interruptions, error handling and clean stop with real project credentials.

## Usage FAQ

Choose FAQ in the header to read scenario-specific usage answers in a right-side drawer. It is available before starting a conversation and does not start a session.


## Sandbox workflow

Review and edit a versioned survey draft, distinguish skipped from unanswered items, choose follow-up permission separately, and submit one sandbox receipt after review.

