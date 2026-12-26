import { useCallback, useMemo } from 'react'
import { activateWorktreeAgentPane } from '@/lib/agent-session/open/use-worktree-agent-activation'
import { SUMMARY_STATE_ORDER } from '@/lib/agent-status/presentation/agent-summary-state-order'
import { sessionParentsForRows } from '@/runtime/agent-orchestration/session-parent-rows'
import { useAppStore } from '@/store/index'
import { useAppViewExternalStore } from '@/store/retained-views/app-state-view'
import type { AgentStatusProjection } from '@/store/slices/agent-status/projection/agent-status-projection'
import { compareWorktreeAgentRows } from '@/store/slices/agent-status/projection/worktree-agent-row-order'
import { useAppStoreFieldsWhen, useAppStoreKey } from '@/store/use-app-store-keys'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { AgentListStatus } from '../../../../../../shared/agent-status/presentation/agent-list-status'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { SessionParentsByPaneKey } from '../../../../../../shared/session-hierarchy/session-parents'
import { lineageFields, type LineageState } from './worktree-agent-rows-projection'

/** Nested sessions whose nearest open parent is in another workspace, by pane key. */
type SessionLinks = {
  childrenOf: ReadonlyMap<string, readonly string[]>
  parentOf: ReadonlyMap<string, string>
  /** Every open session below a parent, when any of them is in another workspace. */
  belowOf: ReadonlyMap<string, readonly string[]>
}

export type CardSessionLinks = SessionLinks & { open: (paneKey: string) => void }

type Rows = Pick<AgentStatusProjection, 'row' | 'rowWorktree'>

const NO_LINKS: SessionLinks = { childrenOf: new Map(), parentOf: new Map(), belowOf: new Map() }

export function linkedParentPaneKey(rows: Rows, paneKey: string): string | undefined {
  const parent = rows
    .row(paneKey)
    ?.sessionParentPaneKeys?.find((key) => key !== paneKey && rows.row(key) !== undefined)
  return parent !== undefined && rows.rowWorktree(parent) !== rows.rowWorktree(paneKey)
    ? parent
    : undefined
}

function sessionsBelow(rows: Rows, nested: SessionParentsByPaneKey): Map<string, string[]> {
  const below = new Map<string, string[]>()
  for (const key of Object.keys(nested).filter((key) => rows.row(key))) {
    for (const ancestor of new Set(rows.row(key)?.sessionParentPaneKeys)) {
      below.set(ancestor, [...(below.get(ancestor) ?? []), key])
    }
  }
  for (const [ancestor, keys] of below) {
    if (keys.every((key) => rows.rowWorktree(key) === rows.rowWorktree(ancestor))) {
      below.delete(ancestor)
    }
  }
  return below
}

function buildLinks(rows: Rows, nested: SessionParentsByPaneKey): SessionLinks {
  const parentOf = new Map<string, string>()
  const children = Object.keys(nested).flatMap((key) => {
    const parent = linkedParentPaneKey(rows, key)
    const row = rows.row(key)
    if (parent === undefined || !row) {
      return []
    }
    parentOf.set(key, parent)
    return [{ parent, row }]
  })
  if (children.length === 0) {
    return NO_LINKS
  }
  children.sort((a, b) => compareWorktreeAgentRows(a.row, b.row))
  const childrenOf = new Map<string, string[]>()
  for (const { parent, row } of children) {
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), row.paneKey])
  }
  return { childrenOf, parentOf, belowOf: sessionsBelow(rows, nested) }
}

const linksKey = ({ childrenOf, belowOf }: SessionLinks): string =>
  JSON.stringify([childrenOf, belowOf].map((map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1))))

let last:
  | {
      projection: AgentStatusProjection
      cursor: number
      nested: SessionParentsByPaneKey
      key: string
      links: SessionLinks
    }
  | undefined

/** Shared by every mounted card, so one status change rebuilds the links once. */
function selectSessionLinks(state: LineageState): SessionLinks {
  const { projection } = state.agentStatusByPaneKey
  const nested = sessionParentsForRows(state)
  const cursor = projection.worktreeChanges.cursor()
  if (last?.projection !== projection || last.cursor !== cursor || last.nested !== nested) {
    const links = buildLinks(projection, nested)
    const key = linksKey(links)
    last = { projection, cursor, nested, key, links: last?.key === key ? last.links : links }
  }
  return last.links
}

export function useCardSessionLinks(
  executionHostId: ExecutionHostId | undefined
): CardSessionLinks {
  const nests = useAppStoreKey('sessionParentsByHost', (byHost) => Object.keys(byHost).length > 0)
  const links = useAppStoreFieldsWhen(nests, lineageFields, selectSessionLinks, NO_LINKS)
  return useMemo(
    () => ({ ...links, open: (key: string) => openLinkedSession(key, executionHostId) }),
    [links, executionHostId]
  )
}

const QUIET_STATES: readonly AgentListStatus[] = ['idle', 'done', 'unverifiable']

/** The most pressing state a folded parent hides, in its own card and in other workspaces. */
export function useFoldedSignal(
  own: AgentListStatus | undefined,
  below: readonly string[]
): AgentListStatus | undefined {
  const projection = useAppStoreKey('agentStatusByPaneKey', (status) => status.projection)
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = below
        .flatMap((key) => [`row\0${key}` as const, `children\0${key}` as const])
        .map((channel) => projection.subscribe(channel, listener))
      return () => stops.forEach((stop) => stop())
    },
    [projection, below]
  )
  const read = useCallback(() => {
    const states = new Set([own])
    for (const key of below) {
      const row = projection.row(key)
      states.add(row && agentRowDisplayDotState(row))
      states.add(projection.display.children(key).signal)
    }
    return SUMMARY_STATE_ORDER.find((state) => states.has(state) && !QUIET_STATES.includes(state))
  }, [projection, below, own])
  return useAppViewExternalStore(subscribe, read, read)
}

/** Opens a session from another workspace's card or menu, and shows its own card. */
export function openLinkedSession(paneKey: string, executionHostId?: ExecutionHostId): void {
  const { projection } = useAppStore.getState().agentStatusByPaneKey
  const row = projection.row(paneKey)
  const worktreeId = projection.rowWorktree(paneKey)
  if (row && worktreeId) {
    activateWorktreeAgentPane(
      worktreeId,
      row.tab.id,
      row.activationPaneKey ?? paneKey,
      executionHostId
    )
  }
}
