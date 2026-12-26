import { useMemo } from 'react'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import type { AgentChildren } from '@/store/slices/agent-status/projection/agent-row-display-model'
import { useFoldedSignal } from './cross-workspace-session-links'
import { SessionManagerMark } from '../../session-role/SessionManagerMark'
import { LinkedParentMark, LinkedSessionRow } from './LinkedSessionRow'
import type { BranchContext } from './worktree-agent-branch-context'

const NONE: readonly string[] = []

/** Counts a row's children in other workspaces with the ones in its own card. */
export function useLinkedBranch(paneKey: string, children: AgentChildren, context: BranchContext) {
  // Picking a send target offers this workspace's agents only.
  const linked = (context.targets ? undefined : context.links.childrenOf.get(paneKey)) ?? NONE
  const signal = useFoldedSignal(children.signal, context.links.belowOf.get(paneKey) ?? NONE)
  const parent = context.links.parentOf.get(paneKey)
  const parentMark = useMemo(
    () => (
      <>
        <SessionManagerMark paneKey={paneKey} />
        {parent && <LinkedParentMark paneKey={parent} />}
      </>
    ),
    [paneKey, parent]
  )
  return {
    linked,
    childCount: children.keys.length + linked.length,
    nestsSessions: children.nestsSessions || linked.length > 0,
    signal,
    parentMark
  }
}

export function LinkedSessionRows({
  paneKeys,
  parent,
  context
}: {
  paneKeys: readonly string[]
  parent: DashboardAgentRow
  context: BranchContext
}) {
  return paneKeys.map((key) => (
    <LinkedSessionRow
      key={key}
      paneKey={key}
      ariaLevel={(parent.lineage?.depth ?? 0) + 2}
      layout={context.agentActivityDisplayMode === 'compact' ? 'compact' : 'full'}
      onOpen={context.links.open}
    />
  ))
}
