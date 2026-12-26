// Which session the user nested each session under. Kept apart from Dispatches, which expire.
import type Database from '../../../../sqlite/sync-database'
import {
  sessionAncestors,
  wouldCreateSessionParentCycle
} from '../../../../../shared/session-hierarchy/session-parents'

export const SESSION_PARENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS session_parents (
  session_id        TEXT PRIMARY KEY,
  parent_session_id TEXT NOT NULL,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS session_parent_pending (
  pane_key          TEXT PRIMARY KEY,
  parent_session_id TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
`

type SessionParentLinks = {
  parentOf: ReadonlyMap<string, string>
  /** Parents of terminal agents that have no Orca session ID yet, by pane. */
  pendingByPane: ReadonlyMap<string, string>
}

export class SessionParentStore {
  // Read on every window graph reply, so held in memory; this process is the only writer.
  private cached: SessionParentLinks | null = null

  constructor(private readonly db: Database.Database) {}

  links(): SessionParentLinks {
    this.cached ??= {
      parentOf: this.readPairs(
        'SELECT session_id AS child, parent_session_id FROM session_parents'
      ),
      pendingByPane: this.readPairs(
        'SELECT pane_key AS child, parent_session_id FROM session_parent_pending'
      )
    }
    return this.cached
  }

  /** False when the link would make a session its own ancestor. */
  link(sessionId: string, parentSessionId: string): boolean {
    if (wouldCreateSessionParentCycle(sessionId, parentSessionId, this.links().parentOf)) {
      return false
    }
    this.write(() => this.upsertLink(sessionId, parentSessionId))
    return true
  }

  linkPane(paneKey: string, parentSessionId: string): void {
    this.write(() =>
      this.db
        .prepare(
          `INSERT INTO session_parent_pending (pane_key, parent_session_id) VALUES (?, ?)
           ON CONFLICT(pane_key) DO UPDATE SET parent_session_id = excluded.parent_session_id`
        )
        .run(paneKey, parentSessionId)
    )
  }

  unlink(sessionId: string): void {
    this.write(() => this.deleteLink(sessionId))
  }

  unlinkPane(paneKey: string): void {
    this.write(() => this.deletePending(paneKey))
  }

  /** The pane's agent now has an ID. An older conversation resumed there keeps its own parent. */
  settlePane(paneKey: string, sessionId: string): boolean {
    const { parentOf, pendingByPane } = this.links()
    const parent = pendingByPane.get(paneKey)
    if (parent === undefined) {
      return false
    }
    this.write(() => {
      this.deletePending(paneKey)
      if (!parentOf.has(sessionId) && !wouldCreateSessionParentCycle(sessionId, parent, parentOf)) {
        this.upsertLink(sessionId, parent)
      }
    })
    return true
  }

  /** A terminal's /clear starts a new ID: it takes the old one's place, unless it already has one. */
  continueAs(sessionId: string, nextSessionId: string): boolean {
    if (!this.isLinked(sessionId) || this.isLinked(nextSessionId)) {
      return false
    }
    const parent = this.links().parentOf.get(sessionId)
    this.write(() => {
      this.deleteLink(sessionId)
      if (parent !== undefined) {
        this.upsertLink(nextSessionId, parent)
      }
      this.moveChildren(sessionId, nextSessionId)
    })
    return true
  }

  /** The session is gone for good: its children move to its own parent, or to the top level. */
  forget(sessionId: string): boolean {
    if (!this.isLinked(sessionId)) {
      return false
    }
    const [grandparent] = sessionAncestors(sessionId, this.links().parentOf)
    this.write(() => {
      this.deleteLink(sessionId)
      if (grandparent !== undefined) {
        this.moveChildren(sessionId, grandparent)
        return
      }
      this.db.prepare('DELETE FROM session_parents WHERE parent_session_id = ?').run(sessionId)
      this.db
        .prepare('DELETE FROM session_parent_pending WHERE parent_session_id = ?')
        .run(sessionId)
    })
    return true
  }

  isLinked(sessionId: string): boolean {
    const { parentOf, pendingByPane } = this.links()
    return (
      parentOf.has(sessionId) ||
      [...parentOf.values(), ...pendingByPane.values()].includes(sessionId)
    )
  }

  private moveChildren(from: string, to: string): void {
    this.db
      .prepare(
        `UPDATE session_parents SET parent_session_id = ?, updated_at = datetime('now')
         WHERE parent_session_id = ?`
      )
      .run(to, from)
    this.db
      .prepare(
        'UPDATE session_parent_pending SET parent_session_id = ? WHERE parent_session_id = ?'
      )
      .run(to, from)
  }

  private upsertLink(sessionId: string, parentSessionId: string): void {
    this.db
      .prepare(
        `INSERT INTO session_parents (session_id, parent_session_id) VALUES (?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           parent_session_id = excluded.parent_session_id, updated_at = datetime('now')`
      )
      .run(sessionId, parentSessionId)
  }

  private deleteLink(sessionId: string): void {
    this.db.prepare('DELETE FROM session_parents WHERE session_id = ?').run(sessionId)
  }

  private deletePending(paneKey: string): void {
    this.db.prepare('DELETE FROM session_parent_pending WHERE pane_key = ?').run(paneKey)
  }

  private readPairs(sql: string): Map<string, string> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the schema above pins both columns as TEXT.
    const rows = this.db.prepare(sql).all() as { child: string; parent_session_id: string }[]
    return new Map(rows.map((row) => [row.child, row.parent_session_id]))
  }

  private write(run: () => void): void {
    this.db.exec('SAVEPOINT session_parents_write')
    try {
      run()
      this.db.exec('RELEASE session_parents_write')
    } catch (error) {
      this.db.exec('ROLLBACK TO session_parents_write; RELEASE session_parents_write')
      throw error
    } finally {
      this.cached = null
    }
  }
}
