import React from 'react'
import { ArrowUpRight, CornerLeftUp } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { useAgentRowConversationName } from '@/components/dashboard/rows/use-agent-row-conversation-name'
import { useTranslate } from '@/i18n/use-translate'
import { agentStateLabel } from '@/lib/agent-status/presentation/agent-state-label'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { cn } from '@/lib/class-names'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { getAgentRowPrimaryText } from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'
import { useAgentPresentation, useWorktreeAgentRow } from './useWorktreeAgentRows'
import { isAgentRowUnvisited } from './worktree-card-agent-ack-inputs'

const stopBubble = (event: React.SyntheticEvent) => event.stopPropagation()

function useSessionName(row: DashboardAgentRow): string {
  const t = useTranslate()
  const name = useAgentRowConversationName(row)
  return (
    name || getAgentRowPrimaryText(row.entry) || agentStateLabel(agentRowDisplayDotState(row), t)
  )
}

function useSessionWorkspaceName(paneKey: string): string {
  const worktreeId = useAgentPresentation(`row\0${paneKey}`, (rows) => rows.rowWorktree(paneKey))
  return useAppStoreFields(
    [
      'repos',
      'worktreesByRepo',
      'detectedWorktreesByRepo',
      'folderWorkspaces',
      'projectGroups',
      'floatingWorkspacePath'
    ],
    (state) => {
      const worktree = worktreeId ? findKnownWorktreeById(state, worktreeId) : undefined
      const repo = state.repos.find(({ id }) => id === worktree?.repoId)
      return [...new Set([repo?.displayName, worktree?.displayName])].filter(Boolean).join('/')
    }
  )
}

/** A child session that lives in another workspace, shown under its parent; opening it goes there. */
export function LinkedSessionRow({
  paneKey,
  ...props
}: {
  paneKey: string
  ariaLevel: number
  layout: 'compact' | 'full'
  onOpen: (paneKey: string) => void
}): React.JSX.Element | null {
  const row = useWorktreeAgentRow(paneKey)
  return row ? <LinkedSessionButton row={row} {...props} /> : null
}

function LinkedSessionButton({
  row,
  ariaLevel,
  layout,
  onOpen
}: {
  row: DashboardAgentRow
  ariaLevel: number
  layout: 'compact' | 'full'
  onOpen: (paneKey: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const name = useSessionName(row)
  const workspace = useSessionWorkspaceName(row.paneKey)
  const unread = isAgentRowUnvisited(
    row,
    useAppStoreEntry('acknowledgedAgentsByPaneKey', row.paneKey) ?? 0
  )
  const label = t('components.sidebar.childSession.linked', '{{name}}, in {{workspace}}', {
    name,
    workspace
  })
  return (
    <button
      type="button"
      draggable={false}
      role="treeitem"
      aria-level={ariaLevel}
      aria-label={label}
      title={label}
      data-linked-session-row=""
      className={cn(
        'worktree-agent-row-hover flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-sm text-left text-[11px] leading-none text-muted-foreground',
        layout === 'full' ? '-ml-1 w-[calc(100%+0.25rem)] pl-1 pr-2' : 'w-full px-1',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-worktree-sidebar-ring'
      )}
      onClick={(event) => {
        event.stopPropagation()
        onOpen(row.paneKey)
      }}
      onKeyDown={stopBubble}
      onMouseDown={stopBubble}
      onPointerDown={stopBubble}
      onDragStart={stopBubble}
    >
      <AgentStateDot
        state={agentRowDisplayDotState(row)}
        size="sm"
        tooltipSide="right"
        unread={unread}
      />
      <span className="inline-flex shrink-0">
        <AgentTypeIcon agentType={row.agentType} size={13} />
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className={unread ? 'font-semibold text-foreground' : 'text-foreground/80'}>
          {name}
        </span>
        {workspace && ` · ${workspace}`}
      </span>
      <ArrowUpRight className="size-3 shrink-0" aria-hidden />
    </button>
  )
}

/** On a child whose parent is in another workspace: names that parent. */
export function LinkedParentMark({ paneKey }: { paneKey: string }): React.JSX.Element | null {
  const row = useWorktreeAgentRow(paneKey)
  return row ? <ParentMark row={row} /> : null
}

function ParentMark({ row }: { row: DashboardAgentRow }): React.JSX.Element {
  const t = useTranslate()
  const name = useSessionName(row)
  const workspace = useSessionWorkspaceName(row.paneKey)
  return (
    <span
      className="inline-flex min-w-0 max-w-20 shrink-0 items-center gap-0.5 text-3xs font-normal text-muted-foreground"
      title={t(
        'components.sidebar.childSession.linkedParent',
        'Child of {{name}}, in {{workspace}}',
        { name, workspace }
      )}
    >
      <CornerLeftUp className="size-2.5 shrink-0" aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  )
}
