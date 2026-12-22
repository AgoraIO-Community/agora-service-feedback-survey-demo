# Agora Service Feedback Survey Demo

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

A voice AI service feedback survey demo built with Agora and Next.js. Discuss a support experience, give an optional satisfaction rating, and describe what could be improved.

**[Try the live demo →](https://agora-service-feedback-survey-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Explore more voice AI demos on Agora Recipes →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Features](#features) · [Tech stack](#tech-stack) · [Run locally](#run-locally) · [Deploy to Vercel](#deploy-to-vercel) · [How it works](#how-it-works) · [Customize](#customize) · [FAQ](#faq) · [More](#more)

<!-- Recipes URL: add the published Agora Recipes page URL here. -->
<!-- Video placement: add a linked cover image here once the actual demo video is ready. Show a caller sharing mixed support feedback, choosing or skipping a rating, and reviewing a faithful spoken recap. Use a descriptive alt and public video URL. Verify playback or fallback links on GitHub and Recipes. -->

<a id="what-you-can-do"></a>

## Features

- **Resolution review:** discuss whether your support issue was resolved, partly resolved, or unresolved.
- **Optional satisfaction rating:** give a one-to-five score, clarify it, or skip the rating.
- **Adaptive follow-ups:** discuss specific positive experiences, concerns, and improvement suggestions.
- **Feedback recap:** ask for a spoken summary and correct anything that does not reflect what you said.
- **Voice and transcript:** share feedback aloud and follow the conversation in text.
- **Feedback:** after a call, tell us how it went and what you want to build. If the demo is not your use case, choose **Don't see your use case?** under the start button. For a self-hosted demo, configure delivery in `lib/submit-feedback.ts` to collect responses.

## Tech Stack

- **Frontend:** Next.js, React, TypeScript.
- **Voice AI:** Agora Conversational AI v3 (`agora-agents` 3.x, Platform API `https://agents.api.agora.io`), RTC and RTM. The v2 implementation is kept on the [`v2` branch](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/tree/v2).
- **Models:** Deepgram STT, OpenAI LLM, MiniMax TTS.

<a id="quick-start"></a>
<a id="run-it"></a>
<a id="try-it"></a>
<a id="conversation"></a>

## Getting Started

### Create with npm

Use Node.js 24 to create a complete editable project:

```bash
npx agora-service-feedback-survey-demo@latest my-app
cd my-app
```

Then follow the installation and configuration steps below. The destination must be new or empty; the creator does not install dependencies or configure credentials. `@latest` uses the latest published version, which may differ from this repository. Maintainers: see [npm releases and Vercel automation](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md).

### Run Locally

You need Node.js 24, pnpm 9.15.9, and an [Agora project](https://console.agora.io/) with Conversational AI enabled.

**1. Install and configure**

Clone or download this repository, then open a terminal in its directory.

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

The first local install records its start time in `.agora-demo-install-time`. pnpm writes it before dependency resolution. With `npm install`, the install script reads the npm process start time when available. Reinstalling preserves the original value.

Create or select a project in [Agora Console](https://console.agora.io/). Open **Manage credentials** and copy its **App ID** and **Primary certificate** into `.env.local` ([instructions](https://docs.agora.io/en/introduction/console-setup)):

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

You don’t need separate API keys for the default speech and language models. Put the App Certificate in `.env.local` and never expose it in browser code.

See [env.local.example](env.local.example) for the configuration template.

**2. Start the app**

```bash
pnpm run doctor
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000), choose **Start voice survey**, and allow microphone access. Ask the assistant to summarize the conversation if needed, then click the hang-up button (**End session**).

Each session ends automatically after 10 minutes; choose Start again to continue.

<a id="deployment"></a>

### Deploy to Vercel

[![Import into Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-service-feedback-survey-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-service-feedback-survey-demo&repository-name=agora-service-feedback-survey-demo)

1. Click the button to clone this repository into your Git account and import it into Vercel.
2. Select **Next.js** and Node.js 24.
3. Add `NEXT_PUBLIC_AGORA_APP_ID` and `NEXT_AGORA_APP_CERTIFICATE` under **Environment Variables**, then deploy.

The maintained Community demo uses GitHub Actions for production deployment after verification. README/documentation-only updates do not deploy; application, asset, dependency and build configuration changes on `main` do. See [maintainer deployment setup](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions) for credentials, path filters and manual deployment. The production workflow runs only in the Community repository.

Use Node.js 24 and a persistent volume for the single-instance Sandbox database. Set `SURVEY_DB_PATH` to its SQLite file. Ephemeral or multi-instance deployments require shared durable storage. Set `SURVEY_TOOL_ORIGIN` to the public HTTPS origin serving the same backend for voice writes. Without it, use the on-screen form to save feedback.

For immediate voice updates, set server-only `AGORA_CUSTOMER_ID` and `AGORA_CUSTOMER_SECRET`. Without both credentials, tool-enabled sessions refresh the questionnaire when a voice turn finishes. Manual edits use the save response. No periodic polling is needed.

### Compare and export survey reports

After confirmation, the questionnaire becomes your receipt. It shows your rating, follow-up choice, answers, and receipt ID. You can end the call or reload the same tab to read it again. Starting a new response returns to the voice and writing options.

For a public demo set `SURVEY_MODE=live`. A signed HttpOnly cookie scopes this browser profile for 24 hours. **Inspector → Survey reports** defaults to this visitor’s submissions. **Include sample data** adds 10 samples to Version 1 and shows 10 samples for simulated Version 0. CSV follows the selected scope and versions. **Reset demo** clears this visitor’s submissions and drafts.

End any voice session in this browser before resetting. If voice review conflicts with saved answers, review again before submitting. Hanging up disconnects the browser immediately. Use **Retry cleanup** if the server cannot confirm completion.

Vercel requires a dedicated database with `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Leave both unset for local libSQL. Expired sessions stop being readable immediately. Expired data is deleted on subsequent use at most once per hour per process, or by calling `GET /api/survey/cleanup` with a server-only `CRON_SECRET` as bearer token.

#### Managed deployments (default)

Set `SURVEY_REPORT_TOKEN` to a private random key on the server (for example, generate one with `openssl rand -hex 32`). Restart the server. Open **Inspector → Survey reports** or `/reports`, enter the key and select one or two versions. **Export CSV** downloads the displayed aggregates. Reports are disabled without the key. Keep it separate from Agora and respondent credentials.

Only submissions count. Ratings exclude skips and missing answers. Reports omit written comments, transcripts, timestamps and respondent identifiers. Small groups can still reveal individual choices. Keep reports private and review the selected groups before sharing.

To publish a revision locally, increment `version` and update `publishedAt` in `lib/survey-definition.json`, then restart with the same database. Preserve question IDs when the meaning stays the same. Existing drafts retain their version. Changing the resolution can change the detail question, which then needs a new answer or an explicit skip. Voice edits from a single turn save together.

## How It Works

1. **Start the survey:** Choose **Start voice survey** and allow microphone access.
2. **Share your experience:** Describe how your support issue was handled.
3. **Discuss the details:** Give an optional rating and explain what worked or could improve.
4. **Review and submit:** Review your answers, skips and separate follow-up choice, then confirm submission to receive a Sandbox receipt.

### Architecture

```mermaid
flowchart TB
  Browser[Browser voice workspace] <-->|Audio over RTC| Agent[Agora voice AI Agent]
  Agent -->|Transcript and events over RTM| Browser
  Browser -->|Start and stop requests| Server[Next.js server]
  Server -->|RTC and RTM tokens| Browser
  Server -->|Start and stop| Agent
  Reference[Bundled scenario reference] -->|Prompt context| Server
```

Next.js issues browser tokens and supplies the scenario instructions when starting the Agora Agent. Conversation behavior is prompt-driven; no live business system is connected. See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

<a id="faq-and-limitations"></a>

## FAQ

### Do I need a support system or survey database to try this demo?

No. You can try the survey with your Agora project and the experience you describe during the call.

### What should I talk about?

Describe whether a support issue was resolved and what worked or could have been better. Try “My issue was resolved, but I had to wait a long time.” If you have no experience to discuss, say you want to use a hypothetical example.

### Can I skip a rating or stop early?

Yes. The one-to-five rating and detail questions are optional. You can correct an answer, skip a question, or end the survey. Ask for a recap if you want to check that the assistant understood your feedback.

### Why can’t I start a voice session?

Check browser microphone permission, the selected input device, and your Agora App ID, App Certificate, and Conversational AI access. Use localhost or HTTPS. Run `pnpm run doctor` for local configuration checks, then use the page’s error message to guide a retry.

### Can I save a copy of the conversation?

Inspector exports timing evidence. The Sandbox receipt and the on-screen response summary are available after submission.

<a id="customize"></a>

### How do I make this demo more realistic?

Configure `SURVEY_TOOL_ORIGIN` for scoped voice writes and adapt the versioned questionnaire in `lib/survey-definition.json`.

### How do I adapt this demo to my own use case?

Customize the agent’s prompt, business tools, and interface for your scenario.

## License and Attribution

Licensed under the [MIT License](LICENSE). Retain the [third-party notices](THIRD_PARTY_NOTICES.md).

## More

- **[Recipes](https://recipes.agora.io/):** Explore more Agora demos and integrations.
- **[Docs](https://docs.agora.io/en/ai):** Learn how to build and extend voice agents.
- **[Console](https://console.agora.io/):** Create projects and manage credentials and usage.
