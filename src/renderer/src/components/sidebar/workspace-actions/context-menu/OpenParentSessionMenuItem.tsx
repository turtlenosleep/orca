import { useState } from 'react'
import { CornerLeftUp } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  linkedParentPaneKey,
  openLinkedSession
} from '../../workspace-card/activity/cross-workspace-session-links'

/** Only for a child whose parent is in another workspace; a parent in this card is already in view. */
export function OpenParentSessionMenuItem({
  paneKey
}: {
  paneKey: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const [parent] = useState(() =>
    linkedParentPaneKey(useAppStore.getState().agentStatusByPaneKey.projection, paneKey)
  )
  return parent ? (
    <DropdownMenuItem onSelect={() => openLinkedSession(parent)}>
      <CornerLeftUp className="size-3.5" />
      {t('components.sidebar.childSession.openParent', 'Go to Parent Session')}
    </DropdownMenuItem>
  ) : null
}
