import type { WorkerStartParams } from '#shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { NO_EDITS, parseDeclaredEdits } from '#shared/session-hierarchy/declared-edits'
import type { z } from 'zod'
import { createChatOrcaSessionIdResolver } from '../../orchestration/addressing/session-lineage/canonical-orca-session-id'
import type { DispatchCreator } from '../../orchestration/db/dispatch-depth'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { storedEdits } from '../../orchestration/db/worker-dispatch/manager-start-limits'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { sessionParentsOf, type SessionParentsHost } from '../runtime-session-parents'

export type DeclaredEdits = {
  edits: string[] | undefined
  /** Set when a manager starts the worker; its limits then apply. */
  managerMaxRunning: number | undefined
}

/** Whether the session that creates a Dispatch is one the user made a manager. */
function isManagerCreator(
  runtime: SessionParentsHost,
  resolveCreator: () => DispatchCreator
): boolean {
  const parents = sessionParentsOf(runtime)
  const roles = parents.store()?.roles
  const creator = roles?.managers().length ? resolveCreator() : undefined
  if (!roles || !creator || creator.kind === 'system') {
    return false
  }
  const sessionId = creator.orcaSessionId
    ? createChatOrcaSessionIdResolver()(creator.orcaSessionId)
    : creator.kind === 'terminal' && creator.paneKey
      ? parents.sessionOfPane(creator.paneKey)
      : undefined
  return sessionId !== undefined && roles.isManager(sessionId)
}

/** Reads `--edits` before anything is created; a manager must declare them for a workspace it shares. */
export function declareWorkerEdits(
  runtime: OrcaRuntimeService,
  params: z.infer<typeof WorkerStartParams>,
  resolveCreator: () => DispatchCreator,
  followUpOf: string | undefined
): DeclaredEdits {
  const manager = isManagerCreator(runtime, resolveCreator)
  const managerMaxRunning = manager
    ? runtime.parts.orchestration.getManagerMaxRunningChildren()
    : undefined
  if (params.edits !== undefined) {
    const parsed = parseDeclaredEdits(params.edits)
    if ('invalid' in parsed) {
      throw invalidEdits(
        `--edits takes paths inside the workspace, such as src/app,README.md, or ${NO_EDITS}; ${JSON.stringify(parsed.invalid)} is not one.`
      )
    }
    return { edits: parsed.edits, managerMaxRunning }
  }
  const earlier = followUpOf ?? params.retryOf
  if (earlier) {
    return { edits: editsOf(runtime.getOrchestrationDb(), earlier), managerMaxRunning }
  }
  if (manager && params.worktree !== 'new-child' && params.worktree !== 'new-top-level') {
    throw invalidEdits(
      `A manager says what each child session may change: add --edits <paths>, relative to the workspace and separated by commas, or --edits ${NO_EDITS} for a task that changes no files.`
    )
  }
  return { edits: undefined, managerMaxRunning }
}

/** The line that tells the worker what its manager declared. */
export function editsBrief(edits: readonly string[] | undefined): string | undefined {
  if (!edits) {
    return undefined
  }
  return edits.length === 0
    ? 'Do not change any files; other sessions may be working in this folder.'
    : `Change only these paths, relative to the workspace root: ${edits.join(', ')}. Other sessions may be working on the rest; if you need another path, ask first.`
}

function editsOf(db: OrchestrationDb, dispatchId: string): string[] | undefined {
  const options = db.workerDispatches.getWorkerDispatch(dispatchId)?.start_options
  try {
    const edits: unknown = options ? JSON.parse(options).edits : undefined
    return Array.isArray(edits) ? storedEdits(edits) : undefined
  } catch {
    return undefined
  }
}

function invalidEdits(message: string): OrchestrationError {
  return new OrchestrationError('invalid_argument', `${message} No effects were applied.`, {
    effectsApplied: false
  })
}
