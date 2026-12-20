import { describe, expect, it } from "vitest";
import { z } from "zod";

// テスト基盤（Vitest + Zod + パスエイリアス）が動くことだけを確かめる。機能実装が入ったら削除する
describe("test setup", () => {
  it("runs vitest with zod", () => {
    expect(z.string().safeParse("ok").success).toBe(true);
  });
});
