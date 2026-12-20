# ai-data-migration

AI と決定論的な処理を組み合わせた、データ移行支援アプリケーションです。学習用のプロジェクトで、プロダクトとしての完成度よりも設計と実装の経験を重視しています。

任意の顧客管理 CSV をアップロードすると、あらかじめ定義されたスキーマへのマッピングを LLM が提案します。人間が提案を確認・修正・承認したあと、決定論的な変換エンジンがデータを変換します。

## 現在の状態

フェーズ 6（UI の実装）まで完了しています。変換ルール、検証、状態遷移は `src/domain/` に、CSV の解析と変換は `src/engine/` に、LLM による提案は `src/llm/` に、セッションの保存と操作は `src/server/` に、画面は `src/app/` にあります。

画面は 2 つです。`/` で CSV をアップロードし、`/sessions/[id]` で元データの確認、マッピングの編集、変換プレビュー、承認、本変換、ダウンロードを行います。AI の提案が失敗したときは、手動でマッピングを作れます。

| フェーズ | 内容 | 状態 |
|---|---|---|
| 1 | リポジトリの初期化・開発環境構築 | 完了 |
| 2 | ドメインモデル・変換ルールの設計 | 完了 |
| 3 | 決定論的な変換エンジンの実装 | 完了 |
| 4 | LLM によるマッピング提案の実装 | 完了 |
| 5 | 承認ワークフローの実装 | 完了 |
| 6 | UI の実装 | 完了 |
| 7 | Evals・テスト・エラーハンドリングの改善 | 未着手 |

## 学習の目的

- LLM の Structured Output
- AI と決定論的な処理の責務分離
- Human-in-the-loop
- ワークフローと状態遷移の管理
- AI の出力のバリデーション
- AI の出力精度の評価（Evals）
- エラーハンドリングとリカバリー
- AI を組み込んだシステムのテスト戦略

## 技術スタック

- Next.js 16（App Router）
- TypeScript（strict mode）
- pnpm
- Tailwind CSS 4
- Zod 4
- Vitest
- papaparse（CSV の解析と書き出し）
- SQLite（Node.js 組み込みの `node:sqlite`。セッションを `data/app.sqlite` に保存する）
- Vercel AI SDK（`ai`）と OpenAI のプロバイダー（`@ai-sdk/openai`）。既定のモデルは `gpt-6.2-sol`

## セットアップ

Node.js 24 と pnpm 10 で動作を確認しています。

```bash
pnpm install
cp .env.example .env.local   # OPENAI_API_KEY を設定する
pnpm dev                     # http://localhost:3000
```

`.env.local` はコミットしません。API キーなどの機密情報をリポジトリに含めないでください。

## コマンド

| コマンド | 内容 |
|---|---|
| `pnpm dev` | 開発サーバーを起動する |
| `pnpm build` | 本番用にビルドする |
| `pnpm lint` | ESLint を実行する |
| `pnpm typecheck` | TypeScript の型検査を実行する |
| `pnpm test` | Vitest を 1 回実行する |
| `pnpm test:watch` | Vitest を監視モードで実行する |
| `pnpm test:live` | 実際の LLM の API を呼ぶテストを実行する（API キーが必要で、費用がかかる） |

## 移行先のスキーマ

初期実装では次の顧客管理スキーマに固定します。

| 項目 | 型 |
|---|---|
| `company_name` | string |
| `contact_name` | string \| null |
| `email` | string \| null |
| `phone_number` | string \| null |
| `address` | string \| null |
| `registered_at` | date \| null |
| `is_active` | boolean \| null |

## スコープ外

認証・認可、マルチテナント、外部システム連携、実際のデータベースへのデータ移行、大規模ファイルへの対応、本番環境へのデプロイ、RAG、マルチエージェントは扱いません。

## データの扱い

学習とテストには架空の顧客データだけを使います。実在の顧客データをアップロードしたり、リポジトリに含めたりしないでください。

開発方針は [AGENTS.md](./AGENTS.md) を参照してください。
