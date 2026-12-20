import { openai } from "@ai-sdk/openai";
import { createProviderRegistry, type LanguageModel } from "ai";

export const DEFAULT_MODEL_ID = "openai:gpt-6.2-sol";

// プロバイダーを足すときは、パッケージを追加してここに 1 行足す。
const providers = { openai };
const registry = createProviderRegistry(providers);

type ModelId = Parameters<typeof registry.languageModel>[0];

/** 「プロバイダー:モデル」の形の ID（例: openai:gpt-6.2-sol）からモデルを返す。 */
export function resolveModel(
  id: string = process.env.LLM_MODEL || DEFAULT_MODEL_ID,
): LanguageModel {
  const separator = id.indexOf(":");
  const provider = id.slice(0, separator);
  if (separator <= 0 || separator === id.length - 1 || !(provider in providers)) {
    throw new Error(
      `LLM_MODEL「${id}」を解釈できません。「プロバイダー:モデル」の形で指定してください（例: ${DEFAULT_MODEL_ID}）。使えるプロバイダー: ${Object.keys(providers).join("、")}`,
    );
  }
  return registry.languageModel(id as ModelId);
}
