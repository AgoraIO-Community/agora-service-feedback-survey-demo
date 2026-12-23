# Agora サービスフィードバック調査 デモ

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

この文書のみを日本語に翻訳しています。アプリの画面と音声会話は英語です。以下の発話例は英語で話してください。日本語訳は意味を確認するためのものです。

Agora と Next.js で構築したサービスフィードバック調査の音声 AI デモです。サポート体験を振り返り、任意で満足度を評価し、改善点を伝えられます。

**[デモを試す →](https://agora-service-feedback-survey-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Agora Recipes で音声 AI デモをもっと探す →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[機能](#features) · [技術構成](#tech-stack) · [ローカル実行](#run-locally) · [Vercel へのデプロイ](#deploy-to-vercel) · [使い方](#how-it-works) · [カスタマイズ](#customize) · [よくある質問](#faq) · [関連リンク](#more)

<a id="what-you-can-do"></a>

<a id="features"></a>

## 機能

- **解決状況の確認：** 解決済み、一部解決、未解決のいずれかを相談します。
- **任意の満足度評価：** 1〜5点で評価し、補足やスキップができます。
- **回答に応じた追加質問：** 良かった点、懸念、改善案を詳しく伝えます。
- **フィードバックの要約：** 音声での要約を依頼し、意図と異なる箇所を訂正できます。
- **音声と文字起こし：** 声でフィードバックし、テキストでも確認できます。
- **フィードバック：** 通話後に使い心地と作りたいものを伝えられます。用途が合わない場合は、開始ボタンの下の **Don't see your use case?** を選びます。セルフホストの場合は、`lib/submit-feedback.ts` で送信先を設定すると回答を収集できます。

<a id="tech-stack"></a>

## 技術構成

- **フロントエンド：**  Next.js、React、TypeScript。
- **音声 AI：**  Agora Conversational AI v3（`agora-agents` 3.x）、RTC、RTM。v2 版は [`v2` ブランチ](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/tree/v2)にあります。
- **モデル：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## はじめに

<a id="run-locally"></a>

### npm でプロジェクトを作成

Node.js 24 で編集可能なプロジェクト全体を作成します。

```bash
npx agora-service-feedback-survey-demo@latest my-app
cd my-app
```

続いて、以下の手順で依存関係と認証情報を設定してください。作成先は存在しないか、空のディレクトリである必要があります。生成ツールは依存関係のインストールや認証情報の設定を行いません。`@latest` は npm の最新公開版を使用するため、リポジトリと異なる場合があります。メンテナー向けの説明は [npm リリースと Vercel 自動化（英語）](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md) を参照してください。

### ローカル実行

Node.js 24、pnpm 9.15.9、Conversational AI を有効にした [Agora プロジェクト](https://console.agora.io/)が必要です。

**1. インストールと設定**

このリポジトリをクローンまたはダウンロードし、そのディレクトリでターミナルを開きます。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

[Agora Console](https://console.agora.io/) でプロジェクトを作成または選択します。**Manage credentials** を開き、**App ID** と **Primary certificate** を `.env.local` にコピーします（[手順](https://docs.agora.io/en/introduction/console-setup)）。

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

デフォルトの音声・言語モデルには別途 API キーは不要です。App Certificate はサーバー専用です。`.env.local` に保存し、ブラウザーのコードに公開しないでください。設定例は [env.local.example](env.local.example) を参照してください。

**2. アプリを起動**

```bash
pnpm run doctor
pnpm run dev
```

[http://localhost:3000](http://localhost:3000) を開き、**Start voice survey** を選んでマイクの使用を許可します。必要に応じて要約を依頼し、終了ボタン（**End session**）で通話を終えます。

各セッションは10分後に自動終了します。続けるには Start again を選択してください。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### Vercel へのデプロイ

[![Vercel にデプロイ](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-service-feedback-survey-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-service-feedback-survey-demo&repository-name=agora-service-feedback-survey-demo)

1. ボタンからリポジトリを自分の Git アカウントにクローンし、Vercel に取り込みます。
2. **Next.js** と Node.js 24 を選びます。
3. **Environment Variables** で `NEXT_PUBLIC_AGORA_APP_ID` と `NEXT_AGORA_APP_CERTIFICATE` を設定してデプロイします。

Community の公式デモは、GitHub Actions で検証に成功した後に本番へデプロイします。README やドキュメントのみの変更ではデプロイせず、`main` のアプリ、静的アセット、依存関係、ビルド設定の変更で実行します。認証情報、パスフィルター、手動デプロイは[メンテナー向けデプロイ設定（英語）](https://github.com/AgoraIO-Community/agora-service-feedback-survey-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)を参照してください。本番デプロイの workflow は Community リポジトリでのみ実行します。

単一インスタンスでは Node.js 24 と永続ボリュームを使い、`SURVEY_DB_PATH` で SQLite ファイルを指定します。複数インスタンスまたは一時ファイルシステムでは共有永続ストレージが必要です。`SURVEY_TOOL_ORIGIN` に同じバックエンドの公開 HTTPS オリジンを設定すると音声で記録できます。未設定でも画面から回答・送信できます。

音声入力の保存直後に同期するには、サーバーに `AGORA_CUSTOMER_ID` と `AGORA_CUSTOMER_SECRET` を設定します。どちらかが未設定の場合は、音声ツールが有効な会話で各ターンの終了時に同期します。手入力には保存結果を使い、定期的なポーリングは行いません。

### アンケートの比較と CSV 出力

送信を確定すると、アンケートの画面に評価、再連絡の許可、各質問への回答、受付番号が表示されます。通話を終了した後や同じタブを再読み込みした後も確認できます。新しい回答を始めるときは音声と文字入力を選び直せます。

公開デモでは `SURVEY_MODE=live` を設定します。署名付き HttpOnly Cookie でブラウザーのプロファイルごとに 24 時間分離します。**Inspector → Survey reports** では初期状態でこの利用者の送信済み回答だけを集計します。**Include sample data** を選ぶとバージョン 1 にサンプル 10 件が加わり、架空の旧版であるバージョン 0 にはサンプル 10 件だけが表示されます。CSV は選択した範囲とバージョンで出力します。**Reset demo** で自分の下書きと回答を削除します。

リセット前にこのブラウザーの音声通話を終了してください。読み上げが保存済みの回答と異なる場合は再確認してから送信します。通話終了時にブラウザーはすぐに切断します。サーバーの停止や後処理を確認できない場合は **Retry cleanup** を押してください。

Vercel では専用の `TURSO_DATABASE_URL` と `TURSO_AUTH_TOKEN` を設定します。ローカル libSQL では両方を空にします。期限後はアクセスできず、次回の利用時にプロセスごとに最大 1 時間に 1 回削除します。`CRON_SECRET` を Bearer トークンにして `GET /api/survey/cleanup` を定期実行することもできます。

#### 管理モード（既定）

サーバーで `SURVEY_REPORT_TOKEN` に専用のランダムなキー（`openssl rand -hex 32` などで生成）を設定して再起動します。**Inspector → Survey reports** または `/reports` からキーを入力し、1 つまたは 2 つのバージョンを選んで **Export CSV** で集計結果を保存します。未設定の場合は無効です。Agora や回答者の認証情報は流用しないでください。

送信済みの回答のみを集計し、平均には評価済みの回答だけを含めます。自由記述、文字起こし、タイムスタンプ、回答者の識別子は含みません。少人数の場合は個人の回答を推測できるため、共有前に集計範囲を確認し、閲覧を制限してください。

`lib/survey-definition.json` の `version` を増やして `publishedAt` を更新し、同じデータベースで再起動します。意味が同じ質問の ID は維持します。既存の下書きは旧バージョンのままです。解決状況を変更して質問が変わった場合は、再回答またはスキップが必要です。1 回の発話に含まれる複数の変更はまとめて保存されます。

<a id="how-it-works"></a>

## 使い方

1. **調査を開始：**  **Start voice survey** を選び、マイクの使用を許可します。
2. **体験を共有：** サポートの問題にどう対応してもらったかを説明します。
3. **詳細を説明：** 任意で評価し、良かった点と改善点を伝えます。
**Answer in writing** または **Start voice survey** を選択します。回答・スキップと個別の連絡許可を確認し、送信を確定すると Sandbox の受付番号が表示されます。

### アーキテクチャ

```mermaid
flowchart TB
  Browser[ブラウザーの音声画面] <-->|RTC 音声| Agent[Agora 音声 AI Agent]
  Agent -->|RTM 文字起こしとイベント| Browser
  Browser -->|開始と停止のリクエスト| Server[Next.js サーバー]
  Server -->|RTC と RTM のトークン| Browser
  Server -->|開始と停止| Agent
  Reference[同梱のシナリオ資料] -->|プロンプトのコンテキスト| Server
```

Next.js がブラウザー用トークンを発行し、Agora Agent の起動時にシナリオの指示を渡します。会話はプロンプトに基づき、実際の業務システムには接続していません。詳細は [ARCHITECTURE.md](ARCHITECTURE.md) を参照してください。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## よくある質問

### 試すにはサポートシステムや調査データベースが必要ですか？

いいえ。Agora プロジェクトと通話で説明する体験だけで試せます。

### 何を話せばよいですか？

問題が解決したか、良かった点、改善点を伝えます。例：「My issue was resolved, but I had to wait a long time.」（訳：「解決しましたが、かなり待ちました。」）実体験がない場合は、仮定の例を使うことを伝えてください。

### 評価を飛ばしたり途中で終了したりできますか？

はい。1〜5点の評価と詳細な質問への回答は任意です。訂正、スキップ、終了ができます。要約を依頼して、フィードバックが正しく理解されたか確認してください。

### 音声セッションを開始できないのはなぜですか？

ブラウザーのマイク権限、入力機器、Agora App ID、App Certificate、Conversational AI の利用権限を確認します。localhost または HTTPS を使ってください。`pnpm run doctor` でローカル設定を確認し、画面のエラーに従って再試行します。

### 会話のコピーを保存できますか？

Inspector から計測データを出力できます。送信後の回答と受付番号は画面で確認できます。

<a id="customize"></a>

### 実際の業務に近づけるにはどうしますか？

音声での記録には `SURVEY_TOOL_ORIGIN` を設定します。質問票のバージョンは `lib/survey-definition.json` で管理します。

### 自分の用途に合わせるにはどうしますか？

用途に合わせて Agent のプロンプト、業務ツール、インターフェースを変更します。

## ライセンスと出典

[MIT License](LICENSE) の下で公開しています。[第三者の権利表記](THIRD_PARTY_NOTICES.md)を保持してください。

<a id="more"></a>

## 関連リンク

- **[Recipes](https://recipes.agora.io/)：** Agora のデモや連携例を探せます。
- **[Docs](https://docs.agora.io/en/ai)：** 音声 Agent の構築と拡張を学べます。
- **[Console](https://console.agora.io/)：** プロジェクト、認証情報、使用量を管理します。
