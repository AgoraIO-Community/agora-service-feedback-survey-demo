# Agora 服务反馈调查演示

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

本文仅翻译文档；应用界面和语音对话仍使用英语。请使用下方英文示例试说，中文仅供理解。

基于 Agora 和 Next.js 的服务反馈调查语音 AI 演示。讨论支持体验、提供可选满意度评分，并说明可改进之处。

**[在线体验 →](https://agora-service-feedback-survey-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[在 Agora Recipes 探索更多语音 AI 演示 →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[功能](#features) · [技术栈](#tech-stack) · [本地运行](#run-locally) · [部署到 Vercel](#deploy-to-vercel) · [使用流程](#how-it-works) · [定制](#customize) · [常见问题](#faq) · [更多](#more)

<a id="what-you-can-do"></a>

<a id="features"></a>

## 功能

- **解决情况回顾：** 讨论问题已解决、部分解决或未解决。
- **可选满意度评分：** 给出 1–5 分、澄清评分或跳过。
- **适应性追问：** 讨论具体的积极体验、顾虑和改进建议。
- **反馈摘要：** 请求口头总结并纠正不符合原意的内容。
- **语音与转写：** 口头分享反馈并查看文字对话。
- **意见反馈：** 通话结束后告诉我们体验如何、你想做什么。如果这不是你的场景，点击开始按钮下方的 **Don't see your use case?**。自托管时，在 `lib/submit-feedback.ts` 中配置提交方式即可收集反馈。

<a id="tech-stack"></a>

## 技术栈

- **前端：**  Next.js、React、TypeScript。
- **语音 AI：**  Agora Conversational AI v3（`agora-agents` 3.x）、RTC、RTM。v2 版本保留在 [`v2` 分支](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/tree/v2)。
- **模型：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## 快速开始

<a id="run-locally"></a>

### 使用 npm 创建项目

使用 Node.js 24 创建完整、可编辑的项目：

```bash
npx agora-service-feedback-survey-demo@latest my-app
cd my-app
```

然后按照下方步骤安装依赖并配置凭据。目标目录必须不存在或为空；生成器不会安装依赖或配置凭据。`@latest` 使用 npm 最新已发布版本，可能与仓库不同。维护者请参阅 [npm 发布与 Vercel 自动化说明（英文）](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md)。

### 本地运行

需要 Node.js 24、pnpm 9.15.9，以及已启用 Conversational AI 的 [Agora 项目](https://console.agora.io/)。

**1. 安装与配置**

克隆或下载本仓库，然后在仓库目录中打开终端。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

在 [Agora Console](https://console.agora.io/) 创建或选择项目。打开 **Manage credentials**，将 **App ID** 和 **Primary certificate** 复制到 `.env.local`（[操作说明](https://docs.agora.io/en/introduction/console-setup)）：

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

默认语音和语言模型无需单独配置 API Key。App Certificate 仅限服务端使用，请保存在 `.env.local`，不要暴露在浏览器代码中。配置模板见 [env.local.example](env.local.example)。

**2. 启动应用**

```bash
pnpm run doctor
pnpm run dev
```

打开 [http://localhost:3000](http://localhost:3000)，选择 **Start voice survey** 并允许使用麦克风。需要时可请助手总结对话，点击挂断按钮（**End session**）结束。

每次会话满 10 分钟自动结束，点击 Start again 可重新开始。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### 部署到 Vercel

[![部署到 Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-service-feedback-survey-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-service-feedback-survey-demo&repository-name=agora-service-feedback-survey-demo)

1. 点击按钮，将本仓库克隆到你的 Git 账户并导入 Vercel。
2. 选择 **Next.js** 和 Node.js 24。
3. 在 **Environment Variables** 中填写 `NEXT_PUBLIC_AGORA_APP_ID` 和 `NEXT_AGORA_APP_CERTIFICATE`，然后部署。

Community 官方演示站通过 GitHub Actions 在验证通过后部署生产环境。仅修改 README 或文档不会部署；`main` 上的应用、静态资源、依赖和构建配置变更会触发部署。凭据、路径过滤和手动部署详见[维护者部署说明（英文）](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)。生产部署 workflow 仅在 Community 仓库运行。

单实例使用 Node.js 24 和持久卷，通过 `SURVEY_DB_PATH` 指定 SQLite 文件。多实例或临时文件系统部署需要共享持久存储。将 `SURVEY_TOOL_ORIGIN` 指向同一后端的公网 HTTPS 地址即可启用语音写入。未配置时仍可用页面填写和提交。

如需在语音保存后立即同步，请在服务端配置 `AGORA_CUSTOMER_ID` 和 `AGORA_CUSTOMER_SECRET`。缺少任一凭据时，已启用语音工具的会话会在每轮对话结束时同步。手动填写直接使用保存结果，页面不会定时轮询问卷。

### 查看和导出问卷报表

确认提交后，问卷原位显示个人回执，包含评分、回访选择、逐题答案和回执编号。挂断或刷新同一标签页后仍可查看。开始新答卷时可以重新选择语音或文字。

公开体验时配置 `SURVEY_MODE=live`。浏览器用签名的 HttpOnly Cookie 隔离访客，24 小时后过期。同一个浏览器配置文件共享体验数据。**Inspector → Survey reports** 默认只汇总当前访客的提交。勾选 **Include sample data** 后，版本 1 加入 10 份样例，模拟历史版本 0 只含 10 份样例。CSV 按所选范围和版本导出。**Reset demo** 只清除此访客的草稿和提交。

重置前请先结束该浏览器中的语音通话。如果语音核对与已保存的回答不一致，需要重新核对后才能提交。挂断时浏览器会立即退出通话。若服务端未能确认停止或清理完成，可点击 **Retry cleanup** 重试。

Vercel 需配置专用库的 `TURSO_DATABASE_URL` 和 `TURSO_AUTH_TOKEN`。本地 libSQL 两项均留空。会话到期后立即禁止读取，后续访问时清理到期数据，每进程每小时最多触发一次。也可以配置 `CRON_SECRET`，用 Bearer 认证定时调用 `GET /api/survey/cleanup`。

#### 自行部署的管理模式（默认）

在服务端把 `SURVEY_REPORT_TOKEN` 设为独立的随机密钥（可用 `openssl rand -hex 32` 生成），重启后通过 **Inspector → Survey reports** 或 `/reports` 输入密钥。选择一个或两个版本，点击 **Export CSV** 导出汇总数据。未配置密钥时关闭报表。请勿复用 Agora 凭据或答卷访问密钥。

报表只统计已提交答卷，均分只计算已评分的答卷。报表不含文字反馈、通话转写、时间戳或答卷人标识。样本较小时仍可能推断个人选择，分享前请检查样本范围并限制访问。

在 `lib/survey-definition.json` 中递增 `version` 并更新 `publishedAt`，保留含义不变的问题 ID。使用同一数据库重启后即可在本地使用新版本，已有草稿沿用旧版。修改解决状态导致追问变化时，需要重新回答或明确跳过。同一轮语音中的多项修改会一起保存。

<a id="how-it-works"></a>

## 使用流程

1. **开始调查：** 选择 **Start voice survey** 并允许使用麦克风。
2. **分享体验：** 说明支持问题是如何被处理的。
3. **讨论细节：** 可选择评分，说明有效之处和可改进之处。
选择 **Answer in writing** 或 **Start voice survey**。核对已答和跳过的题目，单独选择是否允许回访，确认提交后可查看 Sandbox 回执。

### 架构

```mermaid
flowchart TB
  Browser[浏览器语音工作区] <-->|RTC 音频| Agent[Agora 语音 AI Agent]
  Agent -->|RTM 转写和事件| Browser
  Browser -->|启动和停止请求| Server[Next.js 服务端]
  Server -->|RTC 和 RTM token| Browser
  Server -->|启动和停止| Agent
  Reference[内置场景参考资料] -->|提示词上下文| Server
```

Next.js 签发浏览器 token，并在启动 Agora Agent 时提供场景指令。对话行为由提示词驱动，未连接实时业务系统。详见 [ARCHITECTURE.md](ARCHITECTURE.md)。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## 常见问题

### 需要支持系统或调查数据库才能体验吗？

不需要。使用 Agora 项目和通话中描述的体验即可。

### 应该谈些什么？

描述问题是否解决、有效之处和可改进之处。例如：“My issue was resolved, but I had to wait a long time.”（意为“问题解决了，但等了很久。”）没有实际经历时，可以明确使用假设示例。

### 可以跳过评分或提前结束吗？

可以。1–5 分评分和细节问题均为可选。可以修正回答、跳过问题或结束调查；需要时请助手复述摘要，检查它是否理解你的反馈。

### 为什么无法启动语音会话？

检查浏览器麦克风权限、输入设备、Agora App ID、App Certificate 和 Conversational AI 权限。请使用 localhost 或 HTTPS。运行 `pnpm run doctor` 检查本地配置，再按页面错误提示重试。

### 可以保存对话副本吗？

Inspector 导出会话计时数据。提交后可在页面查看答卷与 Sandbox 回执。

<a id="customize"></a>

### 如何让演示更贴近真实业务？

通过 `SURVEY_TOOL_ORIGIN` 配置语音写入，在 `lib/survey-definition.json` 中维护版本化问卷。

### 如何适配自己的场景？

按你的场景定制 Agent 提示词、业务工具和界面。

## 许可与来源

采用 [MIT License](LICENSE)。请保留[第三方声明](THIRD_PARTY_NOTICES.md)。

<a id="more"></a>

## 更多

- **[Recipes](https://recipes.agora.io/)：** 探索更多 Agora 演示与集成。
- **[Docs](https://docs.agora.io/en/ai)：** 学习构建和扩展语音 Agent。
- **[Console](https://console.agora.io/)：** 创建项目，管理凭据和用量。
