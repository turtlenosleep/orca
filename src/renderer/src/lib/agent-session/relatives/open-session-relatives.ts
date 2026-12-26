import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { sessionParentsForRows } from '@/runtime/agent-orchestration/session-parent-rows'
import type { AppState } from '@/store/types'

export type OpenSessionRelatives = {
  row: DashboardAgentRow
  worktreeId: string
  parent: DashboardAgentRow | undefined
  children: readonly DashboardAgentRow[]
}

/** The open sessions right above and below a row, as the sidebar nests them; null once it is closed. */
export function openSessionRelatives(
  state: AppState,
  paneKey: string
): OpenSessionRelatives | null {
  const { projection } = state.agentStatusByPaneKey
  const row = projection.row(paneKey)
  const worktreeId = projection.rowWorktree(paneKey)
  if (!row || !worktreeId) {
    return null
  }
  const parents = sessionParentsForRows(state)
  const parentOf = (key: string): DashboardAgentRow | undefined => {
    const parent = parents[key]?.find((ancestor) => ancestor !== key && projection.row(ancestor))
    return parent === undefined ? undefined : projection.row(parent)
  }
  return {
    row,
    worktreeId,
    parent: parentOf(paneKey),
    children: Object.keys(parents).flatMap((key) => {
      const child = parentOf(key)?.paneKey === paneKey ? projection.row(key) : undefined
      return child ? [child] : []
    })
  }
}
