import { keepPaneOpen } from '../orchestration/db/worker-terminal/worker-bound-terminals'
import { findPaneResources } from '../orchestration/db/worker-terminal/worker-terminal-pane-resources'
import type { OrcaRuntimeService } from '../orca-runtime'
import { sessionParentsOf } from './runtime-session-parents'

/** The user's Keep open on a worker's pane. */
export async function keepPaneOpenAndNested(
  runtime: OrcaRuntimeService,
  paneKey: string
): Promise<void> {
  const db = runtime.getOrchestrationDb()
  keepPaneOpen(db, paneKey)
  const [kept] = findPaneResources(db, paneKey, "release_state = 'retained'")
  await nestKeptWorker(runtime, kept?.owner_dispatch_id)
}

/** A worker kept open outlives its Dispatch, so its place under the session that started it is saved like any child session's. */
export async function nestKeptWorker(
  runtime: OrcaRuntimeService,
  dispatchId: string | undefined
): Promise<void> {
  try {
    const db = runtime.getOrchestrationDb()
    const dispatch = dispatchId ? db.dispatches.getDispatchContextById(dispatchId) : undefined
    if (!dispatch) {
      return
    }
    const parents = sessionParentsOf(runtime)
    const parent =
      dispatch.creator_orca_session_id ??
      (dispatch.creator_pane_key
        ? parents.sessionOfPane(dispatch.creator_pane_key)
        : parents.sessionOfAddress(`run:${dispatch.run_id}`))
    const worker = {
      sessionId: dispatch.assignee_orca_session_id ?? undefined,
      paneKey: dispatch.assignee_pane_key ?? undefined
    }
    if (parent && (worker.sessionId || worker.paneKey) && !parents.isChild(worker)) {
      await parents.linkChild(worker, parent)
    }
  } catch (error) {
    // The worker runs and stays open either way.
    console.warn('[session-parents] a kept worker was not nested', error)
  }
}
