import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { childSessionParentOf } from '@/lib/agent-session/launch/child-session/launch-child-session'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import type { AgentPassOnResult } from '../../../../../shared/agent-conversations/agent-conversation-contracts'

/** Null until the row's agent has reported a session; mail can't name it before that. */
export function rowSessionId(row: DashboardAgentRow): string | null {
  return childSessionParentOf(useAppStore.getState(), row)?.sessionId ?? null
}

export async function passOnToRelatives(
  worktreeId: string,
  request: { id: string; to: string[]; text: string }
): Promise<AgentPassOnResult> {
  return callRuntimeRpc<AgentPassOnResult>(
    runtimeTargetForWorktreeOwner(useAppStore.getState(), worktreeId),
    'agent.passOn',
    request
  )
}
