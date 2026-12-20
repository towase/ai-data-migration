import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// 提案の精度の評価（Evals）。実際の LLM の API を呼ぶので pnpm test には含めず、pnpm eval で実行する。
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/evals/**/*.eval.ts"],
    testTimeout: 1_800_000,
  },
});
