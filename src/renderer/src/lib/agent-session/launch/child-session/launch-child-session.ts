import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { getStructuredAgentSessionTabsByPaneKey } from '@/runtime/native-chat/tab-inventory/structured-agent-session-tabs'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStore } from '@/store/index'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import type { AppState } from '@/store/types'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentLaunchResult } from '../../../../../../shared/agent-launch/contracts/agent-launch-intent'
import { AGENT_LAUNCH_PARENT_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import type { AgentLaunchSurface } from '../../../../../../shared/agent-launch/contracts/agent-launch-surface'
import { createStructuredAgentSessionOperationId } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { errorMessage } from '../../../../../../shared/errors/error-message'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeStatus } from '../../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

export type ChildSessionParent = {
  agent: TuiAgent
  surface: AgentLaunchSurface
  /** Null until the terminal agent reports its conversation; it can't be a parent before that. */
  sessionId: string | null
}

/** What a new child of this row would run, or null when the row is not a session of its own. */
export function childSessionParentOf(
  state: Pick<AppState, 'unifiedTabsByWorktree'>,
  row: DashboardAgentRow
): ChildSessionParent | null {
  if (row.rowSource === 'subagent' || !isTuiAgent(row.agentType)) {
    return null
  }
  const chat = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree).get(row.paneKey)
  return {
    agent: row.agentType,
    surface: chat ? 'chat' : 'terminal',
    sessionId: chat ? chat.entityId : (row.entry.orcaSessionId ?? null)
  }
}

/** Opens the same agent in the same folder, nested under `parent`. */
export async function launchChildSession(
  worktreeId: string,
  parent: ChildSessionParent & { sessionId: string }
): Promise<void> {
  try {
    const target = runtimeTargetForWorktreeOwner(useAppStore.getState(), worktreeId)
    // An older host strips the field and would open an unrelated session.
    if (target.kind === 'environment') {
      const status = await callRuntimeRpc<RuntimeStatus>(target, 'status.get')
      if (!status.capabilities?.includes(AGENT_LAUNCH_PARENT_RUNTIME_CAPABILITY)) {
        toast.error(
          translate(
            'components.sidebar.childSession.hostTooOld',
            "Update Orca on this workspace's host to add child sessions."
          )
        )
        return
      }
    }
    const result = await callRuntimeRpc<AgentLaunchResult>(target, 'agent.launch', {
      agent: parent.agent,
      surface: parent.surface,
      operationId: createStructuredAgentSessionOperationId(createNonSecureContextUuid),
      target: { kind: 'existing', worktree: toRuntimeWorktreeSelector(worktreeId) },
      parentSessionId: parent.sessionId,
      presentation: 'focused',
      launchSource: 'sidebar'
    })
    if (result.warning) {
      toast.warning(result.warning)
    }
  } catch (error) {
    toast.error(
      translate('components.sidebar.childSession.failed', "Couldn't add a child session."),
      { description: errorMessage(error) }
    )
  }
}
