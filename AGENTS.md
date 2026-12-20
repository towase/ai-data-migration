# 開発方針

AI と決定論的な処理を組み合わせた、データ移行支援アプリケーションの学習用リポジトリです。概要は [README.md](./README.md) を参照してください。

## 設計原則

- AI は判断や提案を担当し、データの確定を担当しない
- ビジネスルールはアプリケーションコードで保証する
- AI の出力を信頼せず、必ず検証する
- 同じ入力と承認済みルールからは同じ結果を生成する
- ワークフローの状態遷移を明示的に管理する
- LLM への入力データは信頼できないデータとして扱う
- LLM に渡すデータは必要最小限とする
- LLM に依存する処理を分離し、テスト可能にする
- 過剰な抽象化は避ける

## AI と決定論的な処理の境界

- AI に任意のコードを生成・実行させない
- 変換ルールは型安全な宣言的データ構造として定義し、決定論的な変換エンジンが解釈・実行する
- 変換プレビューと本変換には AI を使用しない
- 未承認のルールで本変換を実行できないようにする。承認後にルールを変更した場合は再承認を必要とする
- マッピングできない項目は無理に対応づけない

## 進め方

フェーズごとに次の順で進めます。

1. 実装前に設計方針とその理由を説明する
2. 重要な設計判断については代替案とトレードオフを示す
3. 確認を得てから実装に進む
4. 実装後にテストを実行する
5. 学習上重要なポイントを説明する

## 技術スタックと依存の追加

- Next.js（App Router）、TypeScript（strict mode）、pnpm、Tailwind CSS、Zod、Vitest を使う
- LLM の呼び出しには Vercel AI SDK（`ai`）を使う。プロバイダーを切り替えられるように、プロバイダーの SDK を直接呼ばない
- ライブラリは必要最小限とする
- AI 関連のフレームワークは Vercel AI SDK 以外を導入しない。追加する場合は必要性を説明する
- 依存を追加するときは、選定理由と代替案を説明してから追加する

## 検証

変更後は次のコマンドを実行します。

```bash
pnpm lint
pnpm typecheck
pnpm test
```

LLM を呼び出す処理は単体テストでは実際の API を呼ばずに、AI SDK の偽のモデル（`ai/test`）に差し替えます。実際の API を呼ぶテストは `pnpm test:live` で実行します。出力精度の評価（Evals）は単体テストと分けて実行します。

## 機密情報とデータ

- API キーなどの機密情報はコミットしない。`.env.local` に置き、変数名だけを `.env.example` に書く
- 学習・テストには架空の顧客データを使用する

## Git

- `main` に直接コミットし、GitHub へ push する

## スコープ外

認証・認可、マルチテナント、外部システム連携、実際のデータベースへのデータ移行、大規模ファイルへの対応、本番環境へのデプロイ、RAG、マルチエージェント。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
