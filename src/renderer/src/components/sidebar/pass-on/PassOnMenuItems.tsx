import { useState } from 'react'
import { ArrowDownToLine, ArrowUpToLine } from 'lucide-react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import {
  openSessionRelatives,
  type OpenSessionRelatives
} from '@/lib/agent-session/relatives/open-session-relatives'
import { rowSessionId } from '@/lib/agent-session/relatives/pass-on-to-relatives'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import { SESSION_RELATIVES_RUNTIME_CAPABILITY } from '../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import type { PassOnDirection } from './pass-on-modal-data'

type MenuKind = 'context' | 'dropdown'

/** "Send to Parent" and "Send to Child", each only when that relative is open. */
export function PassOnMenuItems({
  paneKey,
  menuKind
}: {
  paneKey: string
  menuKind: MenuKind
}): React.JSX.Element | null {
  const [relatives] = useState(() => openSessionRelatives(useAppStore.getState(), paneKey))
  return relatives && (relatives.parent || relatives.children.length > 0) ? (
    <RelativeItems relatives={relatives} menuKind={menuKind} />
  ) : null
}

function RelativeItems({
  relatives,
  menuKind
}: {
  relatives: OpenSessionRelatives
  menuKind: MenuKind
}): React.JSX.Element {
  const t = useTranslate()
  const { row, parent, children, worktreeId } = relatives
  const [target] = useState(() => runtimeTargetForWorktreeOwner(useAppStore.getState(), worktreeId))
  const hostTooOld =
    useStructuredAgentSessionHostCapabilityState(
      target,
      SESSION_RELATIVES_RUNTIME_CAPABILITY,
      true
    ) === 'unsupported'
  const blocked = (targets: OpenSessionRelatives['children']): string | undefined => {
    if (hostTooOld) {
      return t(
        'components.sidebar.passOn.hostTooOld',
        "Update Orca on this workspace's host to send messages between sessions."
      )
    }
    return rowSessionId(row) === null || targets.every((target) => rowSessionId(target) === null)
      ? t(
          'components.sidebar.childSession.parentNotReady',
          "This agent hasn't reported its session yet. Send it a message, then try again."
        )
      : undefined
  }
  const item = (direction: PassOnDirection, targets: OpenSessionRelatives['children']) => {
    const Item = menuKind === 'context' ? ContextMenuItem : DropdownMenuItem
    const Icon = direction === 'parent' ? ArrowUpToLine : ArrowDownToLine
    const reason = blocked(targets)
    return (
      // The title sits outside the item, which ignores the pointer while disabled.
      <div title={reason}>
        <Item
          disabled={reason !== undefined}
          onSelect={() =>
            appStoreActions.openModal('pass-on-session', { paneKey: row.paneKey, direction })
          }
        >
          <Icon className={menuKind === 'dropdown' ? 'size-3.5' : undefined} />
          {direction === 'parent'
            ? t('components.sidebar.passOn.toParent', 'Send to Parent…')
            : t('components.sidebar.passOn.toChild', 'Send to Child…')}
        </Item>
      </div>
    )
  }
  return (
    <>
      {parent ? item('parent', [parent]) : null}
      {children.length > 0 ? item('child', children) : null}
    </>
  )
}
