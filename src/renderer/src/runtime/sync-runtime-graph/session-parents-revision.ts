import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { RuntimeSyncWindowGraphResult } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

let appliedRevision: string | undefined

export function appliedSessionParentsRevision(): string | undefined {
  return appliedRevision
}

export function applySessionParentsReply(
  current: AppState | null | undefined,
  result: RuntimeSyncWindowGraphResult | undefined
): void {
  const reply = result?.sessionParents
  // `byPaneKey` is left out while this window already holds the revision.
  if (reply && !reply.byPaneKey) {
    return
  }
  current?.setSessionParents?.(LOCAL_EXECUTION_HOST_ID, reply?.byPaneKey ?? {}, reply?.managers)
  appliedRevision = reply?.revision
}
