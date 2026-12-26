import { buildAgentRowLineageTree } from '@/lib/agent-status/presentation/agent-row-lineage-model'
import { SUMMARY_STATE_ORDER } from '@/lib/agent-status/presentation/agent-summary-state-order'
import type { AgentListStatus } from '../../../../../shared/agent-status/presentation/agent-list-status'
import type { SessionParentsByPaneKey } from '../../../../../shared/session-hierarchy/session-parents'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { activityThreadStatusId } from '../../activity/threads/activity-thread-presentation'
import type { SidebarThread } from './thread-record'

export type ThreadNesting = {
  depth: number
  childCount: number
  folded: boolean
  /** What folding hides, so a parent still shows work, questions, unread and the open thread. */
  hidden?: { state?: AgentListStatus; unread: boolean; selected: boolean }
}

export type NestedThreads = {
  /** Every visible thread, each parent followed by its children. */
  rows: readonly SidebarThread[]
  /** When anything in the row's top-level group was last active; a group sorts as one. */
  groupTimes: ReadonlyMap<string, number>
  nesting: ReadonlyMap<string, ThreadNesting>
}

type Row = Parameters<typeof buildAgentRowLineageTree>[0][number] & { thread: SidebarThread }

const QUIET_STATES: readonly AgentListStatus[] = ['idle', 'done', 'unverifiable']

/** Each listed thread's nearest listed ancestor. A launched CLI is listed by its tab until it reports. */
function parentRows(
  threads: readonly SidebarThread[],
  parents: SessionParentsByPaneKey
): Map<string, string> {
  const listed = new Set(threads.map((thread) => thread.paneKey))
  const rowOf = (pane: string): string | undefined =>
    [pane, `launch-${parsePaneKey(pane)?.tabId}`].find((key) => listed.has(key))
  const found = new Map<string, string>()
  for (const [pane, ancestors] of Object.entries(parents)) {
    const child = rowOf(pane)
    const parent = child && ancestors.map(rowOf).find((key) => key !== undefined && key !== child)
    if (parent) {
      found.set(child, parent)
    }
  }
  return found
}

const leaves: ThreadNesting[] = []

/** One object per level, so an update elsewhere leaves a memoized row alone. */
const leafAt = (depth: number): ThreadNesting =>
  (leaves[depth] ??= { depth, childCount: 0, folded: false })

/** Orders open threads as groups, newest first; null while none is nested. */
export function nestThreads(
  threads: readonly SidebarThread[],
  parents: SessionParentsByPaneKey,
  folded: ReadonlySet<string>,
  selectedKey: string | undefined
): NestedThreads | null {
  const parentOf = Object.keys(parents).length > 0 ? parentRows(threads, parents) : undefined
  if (!parentOf?.size) {
    return null
  }
  const tree = buildAgentRowLineageTree(
    threads.map((thread): Row => {
      const parent = parentOf.get(thread.paneKey)
      return {
        thread,
        paneKey: thread.paneKey,
        entry: {},
        sessionParentPaneKeys: parent ? [parent] : undefined
      }
    })
  )
  const childrenOf = (row: Row) => tree.childrenByParentPaneKey.get(row.paneKey) ?? []
  const descendants = (row: Row): Row[] =>
    childrenOf(row).flatMap((child) => [child, ...descendants(child)])
  const times = new Map<string, number>()
  const timeOf = (row: Row): number => {
    const time =
      times.get(row.paneKey) ??
      Math.max(row.thread.latestTimestamp, ...childrenOf(row).map((child) => timeOf(child)))
    times.set(row.paneKey, time)
    return time
  }
  const newest = (a: Row, b: Row) => timeOf(b) - timeOf(a)
  const rows: SidebarThread[] = []
  const groupTimes = new Map<string, number>()
  const nesting = new Map<string, ThreadNesting>()
  const list = (row: Row, depth: number, groupTime: number): void => {
    const children = childrenOf(row)
    const isFolded = children.length > 0 && folded.has(row.paneKey)
    rows.push(row.thread)
    groupTimes.set(row.paneKey, groupTime)
    nesting.set(
      row.paneKey,
      children.length === 0
        ? leafAt(depth)
        : {
            depth,
            childCount: children.length,
            folded: isFolded,
            ...(isFolded && { hidden: summarize(descendants(row), selectedKey) })
          }
    )
    if (!isFolded) {
      children.toSorted(newest).forEach((child) => list(child, depth + 1, groupTime))
    }
  }
  tree.rootRows.toSorted(newest).forEach((root) => list(root, 0, timeOf(root)))
  return { rows, groupTimes, nesting }
}

function summarize(rows: readonly Row[], selectedKey: string | undefined): ThreadNesting['hidden'] {
  const states = new Set(rows.map(({ thread }) => activityThreadStatusId(thread)))
  return {
    state: SUMMARY_STATE_ORDER.find((state) => states.has(state) && !QUIET_STATES.includes(state)),
    unread: rows.some(({ thread }) => thread.unread),
    selected: rows.some(({ paneKey }) => paneKey === selectedKey)
  }
}
