// Work a parent session handed a child whose result Orca still owes the parent.
import type Database from '../../../../sqlite/sync-database'

export const SESSION_CHILD_TASK_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS session_child_tasks (
  child_id          TEXT PRIMARY KEY,
  parent_session_id TEXT NOT NULL,
  message_id        TEXT,
  handed_at         INTEGER NOT NULL
);
`

export type SessionChildTask = {
  /** The child's session ID, or its pane until a terminal agent reports one. */
  childId: string
  parentSessionId: string
  /** The mail the child must have read before its turn counts; null when its launch prompt was the work. */
  messageId: string | null
  handedAt: number
}

export class SessionChildTasks {
  // Checked on every agent status change, so held in memory; this process is the only writer.
  private cached: readonly SessionChildTask[] | null = null

  constructor(private readonly db: Database.Database) {}

  list(): readonly SessionChildTask[] {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the schema above pins every selected column.
    this.cached ??= this.db
      .prepare(
        `SELECT child_id AS childId, parent_session_id AS parentSessionId,
                message_id AS messageId, handed_at AS handedAt
           FROM session_child_tasks ORDER BY handed_at`
      )
      .all() as SessionChildTask[]
    return this.cached
  }

  of(childId: string): SessionChildTask | undefined {
    return this.list().find((task) => task.childId === childId)
  }

  /** A child owes one result at a time: newer work replaces the older, and its result covers both. */
  handOver(task: SessionChildTask): void {
    this.run(
      `INSERT INTO session_child_tasks (child_id, parent_session_id, message_id, handed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(child_id) DO UPDATE SET parent_session_id = excluded.parent_session_id,
         message_id = excluded.message_id, handed_at = excluded.handed_at`,
      task.childId,
      task.parentSessionId,
      task.messageId,
      task.handedAt
    )
  }

  settle(childId: string): void {
    this.run('DELETE FROM session_child_tasks WHERE child_id = ?', childId)
  }

  /** The parent is gone for good, so nobody waits for these results. */
  forgetParent(sessionId: string): void {
    this.run('DELETE FROM session_child_tasks WHERE parent_session_id = ?', sessionId)
  }

  rename(from: string, to: string): void {
    this.run('UPDATE OR REPLACE session_child_tasks SET child_id = ? WHERE child_id = ?', to, from)
    this.run(
      'UPDATE session_child_tasks SET parent_session_id = ? WHERE parent_session_id = ?',
      to,
      from
    )
  }

  /** Whether the child has read the mail that carries its work; `gone` when that mail never landed. */
  mailState({ messageId }: SessionChildTask): 'read' | 'unread' | 'gone' {
    if (messageId === null) {
      return 'read'
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: `read` is a NOT NULL INTEGER column.
    const row = this.db.prepare('SELECT read FROM messages WHERE id = ?').get(messageId) as
      | { read: number }
      | undefined
    return row === undefined ? 'gone' : row.read === 0 ? 'unread' : 'read'
  }

  /** A rolled-back write must not leave its rows behind here. */
  invalidate(): void {
    this.cached = null
  }

  private run(sql: string, ...values: (string | number | null)[]): void {
    this.db.prepare(sql).run(...values)
    this.cached = null
  }
}
