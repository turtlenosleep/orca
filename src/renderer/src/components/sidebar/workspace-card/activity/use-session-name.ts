import { useAgentRowConversationName } from '@/components/dashboard/rows/use-agent-row-conversation-name'
import { useTranslate } from '@/i18n/use-translate'
import { agentStateLabel } from '@/lib/agent-status/presentation/agent-state-label'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { getAgentRowPrimaryText } from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'

export function useSessionName(row: DashboardAgentRow): string {
  const t = useTranslate()
  const name = useAgentRowConversationName(row)
  return (
    name || getAgentRowPrimaryText(row.entry) || agentStateLabel(agentRowDisplayDotState(row), t)
  )
}
