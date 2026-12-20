import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// 実際の LLM の API を呼ぶテスト。費用がかかるので pnpm test には含めず、pnpm test:live で実行する。
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.live.ts"],
    testTimeout: 120_000,
  },
});
