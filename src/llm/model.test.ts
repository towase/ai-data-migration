import { describe, expect, it } from "vitest";
import { resolveModel } from "./model";

describe("resolveModel", () => {
  it("「プロバイダー:モデル」の形の ID を受け付ける", () => {
    expect(() => resolveModel("openai:gpt-6.2-sol")).not.toThrow();
  });

  it.each(["gpt-6.2-sol", "unknown:model", "openai:", ":model"])(
    "%s は使い方を示すエラーにする",
    (id) => {
      expect(() => resolveModel(id)).toThrow(/プロバイダー:モデル/);
    },
  );
});
