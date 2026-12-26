import { Crown } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useIsManagerRow } from '@/runtime/agent-orchestration/session-manager-rows'

/** Marks a session the user made a manager. */
export function SessionManagerMark({ paneKey }: { paneKey: string }): React.JSX.Element | null {
  const t = useTranslate()
  const label = t('components.sidebar.sessionRole.manager', 'Manager')
  return useIsManagerRow(paneKey) ? (
    <span
      className="inline-flex shrink-0 text-muted-foreground"
      role="img"
      aria-label={label}
      title={label}
    >
      <Crown className="size-3" aria-hidden />
    </span>
  ) : null
}
