// What a manager session may start while its earlier workers still run.
import { overlappingEdit } from '../../../../../shared/session-hierarchy/declared-edits'
import {
  MANAGER_CHILDREN_LIMIT_CODE,
  MANAGER_EDITS_OVERLAP_CODE
} from '../../../../../shared/session-hierarchy/session-manager'
import { worktreeIdsEqual } from '../../../../../shared/worktree/id'
import { OrchestrationError } from '../../orchestration-error'
import type { DispatchCreator } from '../dispatch-depth'
import type { OrchestrationDb } from '../orchestration-db'
import { isEquivalentPaneKey } from '../pane-key-match'
import { WORKER_DISPATCH_WORKTREE_EXPR } from './worker-created-worktrees'

export type ManagerStart = {
  maxRunning: number
  /** Absent for a follow-up to a worker that declared none. */
  edits?: readonly string[]
  /** Null for a workspace made for this worker. */
  workspace: string | null
}

type RunningRow = {
  id: string
  name: string | null
  workspace: string | null
  edits: string | null
  creator_handle: string | null
  creator_pane_key: string | null
  creator_orca_session_id: string | null
}

const startOption = (key: string) =>
  `CASE WHEN json_valid(w.start_options) THEN json_extract(w.start_options, '$.${key}') END`

const RUNNING_WORKERS_SQL = `
  SELECT d.id, COALESCE(t.display_name, t.task_title) AS name,
         COALESCE(${startOption('managedWorkspace')}, ${WORKER_DISPATCH_WORKTREE_EXPR}) AS workspace,
         ${startOption('edits')} AS edits,
         d.creator_handle, d.creator_pane_key, d.creator_orca_session_id
    FROM worker_dispatches w
    JOIN dispatch_contexts d ON d.id = w.dispatch_id
    LEFT JOIN tasks t ON t.id = d.task_id
   WHERE w.state IN ('starting', 'ready', 'start_unknown', 'stopping', 'stop_unknown')
   ORDER BY d.rowid`

/** Runs in the start's own transaction, so two starts at once cannot both take the last place. */
export function assertManagerMayStart(
  db: OrchestrationDb,
  creator: DispatchCreator,
  start: ManagerStart
): void {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the query selects exactly the row type's columns.
  const running = (db.db.prepare(RUNNING_WORKERS_SQL).all() as RunningRow[]).filter((row) =>
    startedBy(row, creator)
  )
  const { edits, workspace } = start
  if (edits && workspace !== null) {
    for (const row of running) {
      const shared =
        row.workspace !== null && worktreeIdsEqual(row.workspace, workspace)
          ? overlappingEdit(edits, storedEdits(row.edits))
          : undefined
      if (shared !== undefined) {
        throw refused(
          MANAGER_EDITS_OVERLAP_CODE,
          `${describe(row)} may still be changing ${shared === '.' ? 'files in this workspace' : shared}, so a second worker can't edit it yet.`,
          `Start this task after ${row.id} reports; Orca wakes you then. If the two must run together, use --worktree new-child.`
        )
      }
    }
  }
  if (running.length >= start.maxRunning) {
    throw refused(
      MANAGER_CHILDREN_LIMIT_CODE,
      `This manager already has ${running.length} of at most ${start.maxRunning} child sessions running: ${running.map(describe).join(', ')}.`,
      'Start this task after one of them reports; Orca wakes you then. Stop one that is gone for good with worker-stop.'
    )
  }
}

export function storedEdits(value: unknown): string[] {
  let edits = value
  if (typeof value === 'string') {
    try {
      edits = JSON.parse(value)
    } catch {
      return []
    }
  }
  return Array.isArray(edits) ? edits.filter((path) => typeof path === 'string') : []
}

function startedBy(row: RunningRow, creator: DispatchCreator): boolean {
  if (creator.kind === 'system') {
    return false
  }
  if (creator.orcaSessionId && row.creator_orca_session_id) {
    return row.creator_orca_session_id === creator.orcaSessionId
  }
  return (
    creator.kind === 'terminal' &&
    (row.creator_handle === creator.handle ||
      (creator.paneKey !== undefined &&
        row.creator_pane_key !== null &&
        isEquivalentPaneKey(row.creator_pane_key, creator.paneKey)))
  )
}

const describe = (row: RunningRow): string => (row.name ? `${row.id} ("${row.name}")` : row.id)

function refused(code: string, reason: string, nextStep: string): OrchestrationError {
  return new OrchestrationError(code, `${reason} ${nextStep} No effects were applied.`, {
    effectsApplied: false,
    nextSteps: [nextStep]
  })
}
