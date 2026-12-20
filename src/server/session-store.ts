import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SessionSchema, type Session } from "@/domain/session";

export type SessionStore = {
  get(id: string): Session | null;
  save(session: Session): void;
};

/** path に ":memory:" を渡すと、プロセスの中だけのデータベースになる（テスト用）。 */
export function createSessionStore(path: string): SessionStore {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  const select = db.prepare("SELECT data FROM sessions WHERE id = ?");
  const upsert = db.prepare(`
    INSERT INTO sessions (id, data, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
  `);

  return {
    get(id) {
      const row = select.get(id);
      if (row === undefined) return null;
      // 保存した JSON も外から来たデータとして検証する。スキーマを変えたあとの古い行を黙って使わないため。
      return SessionSchema.parse(JSON.parse(String(row.data)));
    },
    save(session) {
      upsert.run(session.id, JSON.stringify(session), session.updatedAt);
    },
  };
}
