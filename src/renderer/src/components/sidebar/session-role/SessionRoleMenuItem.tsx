import { useState } from 'react'
import { Crown } from 'lucide-react'
import { toast } from 'sonner'
import { ContextMenuItem, ContextMenuShortcut } from '@/components/ui/context-menu'
import { DropdownMenuItem, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import {
  childSessionParentOf,
  type ChildSessionParent
} from '@/lib/agent-session/launch/child-session/launch-child-session'
import { isManagerRow } from '@/runtime/agent-orchestration/session-manager-rows'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import { SESSION_ROLES_RUNTIME_CAPABILITY } from '../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import type { AgentSetRoleResult } from '../../../../../shared/agent-conversations/agent-conversation-contracts'
import { errorMessage } from '../../../../../shared/errors/error-message'
import type { SessionRole } from '../../../../../shared/session-hierarchy/session-manager'

type MenuKind = 'context' | 'dropdown'

async function setRole(
  target: ReturnType<typeof runtimeTargetForWorktreeOwner>,
  id: string,
  role: SessionRole | null
): Promise<void> {
  try {
    await callRuntimeRpc<AgentSetRoleResult>(target, 'agent.setRole', { id, role })
  } catch (error) {
    toast.error(
      translate('components.sidebar.sessionRole.failed', "Couldn't change the session's role."),
      { description: errorMessage(error) }
    )
  }
}

/** "Make Manager" on an open session, or the way back on one that is. */
export function SessionRoleMenuItem({
  paneKey,
  menuKind
}: {
  paneKey: string
  menuKind: MenuKind
}): React.JSX.Element | null {
  const [opened] = useState(() => {
    const state = useAppStore.getState()
    const { projection } = state.agentStatusByPaneKey
    const row = projection.row(paneKey)
    const worktreeId = projection.rowWorktree(paneKey)
    const session = row && childSessionParentOf(state, row)
    return session && worktreeId
      ? { session, worktreeId, isManager: isManagerRow(state, paneKey) }
      : null
  })
  return opened ? <RoleItem {...opened} menuKind={menuKind} /> : null
}

function RoleItem({
  session: { sessionId, surface },
  worktreeId,
  isManager,
  menuKind
}: {
  session: ChildSessionParent
  worktreeId: string
  isManager: boolean
  menuKind: MenuKind
}): React.JSX.Element {
  const t = useTranslate()
  const [target] = useState(() => runtimeTargetForWorktreeOwner(useAppStore.getState(), worktreeId))
  const hostTooOld =
    useStructuredAgentSessionHostCapabilityState(target, SESSION_ROLES_RUNTIME_CAPABILITY, true) ===
    'unsupported'
  const blocked = hostTooOld
    ? t(
        'components.sidebar.sessionRole.hostTooOld',
        "Update Orca on this workspace's host to make sessions managers."
      )
    : sessionId === null
      ? t(
          'components.sidebar.childSession.parentNotReady',
          "This agent hasn't reported its session yet. Send it a message, then try again."
        )
      : undefined
  const [Item, Hint] =
    menuKind === 'context'
      ? [ContextMenuItem, ContextMenuShortcut]
      : [DropdownMenuItem, DropdownMenuShortcut]
  const terminal = surface === 'terminal' && !isManager
  const hint = terminal
    ? t(
        'components.sidebar.sessionRole.terminalHint',
        'A terminal agent gets the rules as a message and can lose them after a long conversation. A chat is told again each time.'
      )
    : undefined
  return (
    // The title sits outside the item, which ignores the pointer while disabled.
    <div title={blocked ?? hint}>
      <Item
        disabled={blocked !== undefined}
        onSelect={() => {
          if (sessionId !== null) {
            void setRole(target, sessionId, isManager ? null : 'manager')
          }
        }}
      >
        <Crown className={menuKind === 'dropdown' ? 'size-3.5' : undefined} />
        {isManager
          ? t('components.sidebar.sessionRole.end', 'Remove Manager Role')
          : t('components.sidebar.sessionRole.make', 'Make Manager')}
        {terminal && (
          <Hint>{t('components.sidebar.sessionRole.betterInChat', 'Works best in a chat')}</Hint>
        )}
      </Item>
    </div>
  )
}
