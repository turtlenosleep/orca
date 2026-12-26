import { useState } from 'react'
import { ListTree } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import {
  childSessionParentOf,
  launchChildSession
} from '@/lib/agent-session/launch/child-session/launch-child-session'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { useAppStore } from '@/store/index'

export function NewChildSessionMenuItem({
  agent,
  worktreeId
}: {
  agent: DashboardAgentRow
  worktreeId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const [parent] = useState(() => childSessionParentOf(useAppStore.getState(), agent))
  if (!parent) {
    return null
  }
  const { sessionId } = parent
  const label = (
    <>
      <ListTree className="size-3.5" />
      {t('components.sidebar.childSession.new', 'New Child Session')}
    </>
  )
  return sessionId === null ? (
    // The title sits outside the item, which ignores the pointer while disabled.
    <div
      title={t(
        'components.sidebar.childSession.parentNotReady',
        "This agent hasn't reported its session yet. Send it a message, then try again."
      )}
    >
      <DropdownMenuItem disabled>{label}</DropdownMenuItem>
    </div>
  ) : (
    <DropdownMenuItem
      onSelect={() => void launchChildSession(worktreeId, { ...parent, sessionId })}
    >
      {label}
    </DropdownMenuItem>
  )
}
