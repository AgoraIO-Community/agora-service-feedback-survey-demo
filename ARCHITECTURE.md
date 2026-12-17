# Service Feedback Survey Architecture

## Components

RTC carries audio and RTM carries transcript and Agent events. Both survey routes share the same versioned draft and SQLite transaction implementation.

## Session time limit

LandingPage enforces a ten-minute browser session deadline from successful startup. It reuses the manual stop flow, checks wall time every second and on focus/visibility changes, and retries an unconfirmed stop once after a second. The browser disconnects immediately, retains the transcript and shows a timeout notice; starting again resets the deadline. Effect cleanup removes the timer/listeners. This is not a server-side usage cap: closed pages, suspended devices and network failures can delay Agent shutdown.

The conversation header shows a small, muted countdown (10:00 left) immediately before the connection status. The last minute is highlighted, with an automatic-stop notice for screen readers. At the deadline the call view closes. If confirmation or ticket cleanup still fails, Retry cleanup targets the original agent. Screen readers do not announce every tick.

## Start and stop

The page requests an RTC/RTM token and starts the managed Agent using requester_id and channel_name. RTM is ready before the RTC conversation component mounts. End conversation unmounts hook-owned media and starts RTM logout locally. The server stops the Agent and revokes the voice ticket independently. If ticket deletion fails, it tries to expire the ticket in place. A scoped tool invite attaches the current draft.

## State and ownership

The browser keeps a random draft access key in tab session storage. The server stores only its hash. The draft keeps the published questionnaire version and the user's answers, including explicit skips and a separate follow-up permission. The page loads once and uses the response to each manual write. Successful voice writes publish only a revision and stage on the bound RTM channel. The browser fetches its own authorized snapshot when a newer notice arrives, including review and submission at the same revision. It also reconciles on voice join, reconnect, return to the foreground and hangup. Without server publishing credentials, tool-enabled calls refresh on completed turns. There is no periodic survey read, and a receipt stops background synchronisation. Reloading the tab resumes the draft or its receipt.

The invite handler checks the draft owner, fresh server-issued channel and RTC identity before attaching tools. Hosted tool requests use a separate ten-minute capability bound to that draft. Both survey endpoints validate writes in the same SQLite transaction. Every edit advances the revision and invalidates its review. A contradictory voice review also revokes prior confirmation in the same transaction before the API returns 409. The stored answers stay unchanged. A confirmed revision can create one response per draft. Retries read the original receipt.

## Edits and reports

SurveyPanel renders a submitted snapshot as a read-only receipt in place of the form. LandingPage keeps the active voice controls until hangup. Starting over after submission clears the tab’s draft key and returns to the choice of voice or writing. An unfinished response keeps its key across calls.

**Inspector → Survey reports** opens the aggregate view separately. Live reports use `visitorVersions` by default. The existing `versions` aggregates include samples for opt-in comparisons. Both views use the same selected versions for display and CSV. The latest published questionnaire is current, even if a retired version has a higher number.

The hosted Agent sends all explicit changes in one `save_survey_turn` call. Its schema comes from the pinned questionnaire. The store validates the whole turn against one revision and processes resolution before detail. A changed detail prompt invalidates the old answer until the caller answers again or explicitly skips. Voice review checks the proposed rating, choices, text answer statuses and contact decision against the stored draft before issuing confirmation.

In managed mode the operator page at `/reports` requests a fresh snapshot with a dedicated server key, `SURVEY_REPORT_TOKEN`. Without it the route is disabled. The API returns questionnaire metadata and aggregate counts only. Published versions with no submissions remain visible, as do retired versions with responses. The client compares stable question IDs and generates a CSV for the selected versions. Version totals repeat per question. Protect small cohorts from disclosure.

## Deployment

Run the single-instance SQLite Sandbox on a writable persistent volume. Configure `SURVEY_DB_PATH` and set `SURVEY_TOOL_ORIGIN` to this backend's public HTTPS origin for hosted voice writes. Ephemeral and multi-instance deployments require shared durable storage. Without a tool origin, the voice session provides conversational guidance and the user can fill out the form.

## Usage FAQ ownership

`components/ScenarioFaq.tsx` owns static usage answers; `styles/faq.css` owns disclosure styling, scrolling and transitions. Its header trigger and content share a Radix Dialog root in `LandingPage`. Dialog handles focus trapping, Escape/backdrop dismissal and returning focus to the trigger. FAQ has no session or business API calls.


## Conversation behavior

The Sandbox questionnaire pins each draft to a published version. The browser and scoped voice tools save individual answers, skips and a separate follow-up choice. Review and confirm the current revision to create one immutable response and receipt. No callback is scheduled.

## Token lifetime compatibility

Browser RTC/RTM tokens and server-side Agent/REST tokens use the shared ten-minute `TOKEN_LIFETIME_SECONDS` duration. Token builders take durations, not Unix expiry timestamps. Keep the App Certificate and ConvoAI-capable REST tokens on the server.

The Agent start/stop routes explicitly mint tokens with `ConvoAITokenBuilder.buildToken` and pass the supported SDK `authToken` / session `token` options. This avoids the `agora-agents` 2.14.0 / `agora-token` 2.0.7 positional-argument mismatch: the SDK helper otherwise treats publisher role `1` as a one-second token lifetime. Do not patch installed dependencies or add blanket overrides. `verify:api` exercises the real SDK serialization with intercepted network transport, decodes and verifies actual signed tokens, and checks a 600-second lifetime for browser, REST start, Agent RTC/RTM and REST stop tokens. Revisit the explicit-token compatibility path only after an upstream SDK correction passes this regression and live acceptance.

## Lint dependency security compatibility

The registry audit reports GHSA-g3hv-75wg-m249 in minimatch 10.2.6, including the latest typescript-estree 8.72.2 dependency range. A parent-scoped pnpm override selects minimatch 11.0.1 only for `@typescript-eslint/typescript-estree>minimatch`; it does not replace unrelated consumers. Node.js 24 satisfies its runtime requirement, and the caller uses the retained CommonJS `minimatch` function with `dot: true`. Recheck and remove this compatibility override when the upstream dependency range includes a patched version. Run the complete verification suite and an official-registry audit after lockfile updates.

## Live demo storage and voice updates

Use `SURVEY_MODE=live` for signed 24-hour browser scopes with isolated reports, sample aggregates, CSV and per-visitor reset. The default managed mode requires a report key. Set both `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for a dedicated hosted database. Otherwise use local libSQL outside Vercel. Expiry checks apply immediately. Cleanup runs on access and can also run via `GET /api/survey/cleanup` with a `CRON_SECRET` bearer token.

A new voice call replaces the previous ticket for its draft. Reviews and submissions use the revision and review recorded on the ticket. RTM notifications carry no answers. Local single-process deployments without RTM publishing use a draft-scoped change stream. Completed turns and reconnection reconcile state without periodic reads.
