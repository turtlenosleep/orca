// The role the user gave a session, kept until the user takes it back or deletes the session.
import type Database from '../../../../sqlite/sync-database'

export const SESSION_ROLE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS session_roles (
  session_id TEXT PRIMARY KEY,
  -- manager, or ended while a chat has yet to hear that it is no longer one.
  role       TEXT NOT NULL,
  set_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
`

export type StoredSessionRole = 'manager' | 'ended'

export class SessionRoles {
  // Read on every turn, start and status change, so held in memory; this process is the only writer.
  private cached: ReadonlyMap<string, StoredSessionRole> | null = null

  constructor(private readonly db: Database.Database) {}

  all(): ReadonlyMap<string, StoredSessionRole> {
    if (!this.cached) {
      const query = this.db.prepare('SELECT session_id AS id, role FROM session_roles')
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only `set` below writes the table.
      const rows = query.all() as { id: string; role: StoredSessionRole }[]
      this.cached = new Map(rows.map(({ id, role }) => [id, role]))
    }
    return this.cached
  }

  isManager(sessionId: string): boolean {
    return this.all().get(sessionId) === 'manager'
  }

  managers(): string[] {
    return [...this.all()].flatMap(([id, role]) => (role === 'manager' ? [id] : []))
  }

  set(sessionId: string, role: StoredSessionRole): void {
    this.db
      .prepare(
        `INSERT INTO session_roles (session_id, role) VALUES (?, ?)
         ON CONFLICT(session_id) DO UPDATE SET role = excluded.role, set_at = datetime('now')`
      )
      .run(sessionId, role)
    this.cached = null
  }

  remove(sessionId: string): boolean {
    if (!this.all().has(sessionId)) {
      return false
    }
    this.db.prepare('DELETE FROM session_roles WHERE session_id = ?').run(sessionId)
    this.cached = null
    return true
  }

  /** A terminal's /clear starts a new ID, which keeps the role unless it already has its own. */
  continueAs(sessionId: string, nextSessionId: string): boolean {
    if (!this.all().has(sessionId) || this.all().has(nextSessionId)) {
      return false
    }
    this.db
      .prepare('UPDATE session_roles SET session_id = ? WHERE session_id = ?')
      .run(nextSessionId, sessionId)
    this.cached = null
    return true
  }
}
