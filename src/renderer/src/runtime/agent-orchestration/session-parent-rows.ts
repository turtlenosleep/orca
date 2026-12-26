import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import type { SessionParentsByPaneKey } from '../../../../shared/session-hierarchy/session-parents'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { rowIdentities, type RowIdentities } from './orchestration-row-identities'
import { rowOnHost, type TerminalHosts } from './remote-row-orchestration'
import { terminalProvenance } from './terminal-provenance'

type SessionParentsByHost = Record<string, SessionParentsByPaneKey>
type SessionParentState = Parameters<typeof rowIdentities>[0] &
  Parameters<typeof terminalProvenance>[0] & { sessionParentsByHost?: SessionParentsByHost }

export const NO_SESSION_PARENTS: SessionParentsByPaneKey = Object.freeze({})

let cache:
  | {
      byHost: SessionParentsByHost
      rows: RowIdentities
      terminals: TerminalHosts
      parents: SessionParentsByPaneKey
    }
  | undefined

/** Nested sessions by this window's row keys; another host names its panes by its own keys. */
export function sessionParentsForRows(state: SessionParentState): SessionParentsByPaneKey {
  const byHost = state.sessionParentsByHost
  const local = byHost?.[LOCAL_EXECUTION_HOST_ID] ?? NO_SESSION_PARENTS
  if (!byHost || Object.keys(byHost).every((host) => host === LOCAL_EXECUTION_HOST_ID)) {
    return local
  }
  const rows = rowIdentities(state)
  const terminals = terminalProvenance(state)
  if (cache?.byHost === byHost && cache.rows === rows && cache.terminals === terminals) {
    return cache.parents
  }
  const parents: Record<string, readonly string[]> = { ...local }
  for (const [host, nested] of Object.entries(byHost)) {
    if (host === LOCAL_EXECUTION_HOST_ID) {
      continue
    }
    for (const [paneKey, ancestors] of Object.entries(nested)) {
      const row = rowOnHost(host, paneKey, rows, terminals)
      if (row) {
        parents[row] = ancestors.flatMap((key) => rowOnHost(host, key, rows, terminals) ?? [])
      }
    }
  }
  const previous = cache?.parents
  cache = {
    byHost,
    rows,
    terminals,
    parents: previous && sameSessionParents(previous, parents) ? previous : parents
  }
  return cache.parents
}

function sameAncestors(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  return (
    left === right ||
    (left?.length === right?.length && (left ?? []).every((key, index) => key === right?.[index]))
  )
}

export function sameSessionParents(
  left: SessionParentsByPaneKey,
  right: SessionParentsByPaneKey
): boolean {
  return changedSessionParentKeys(left, right).length === 0
}

export function changedSessionParentKeys(
  before: SessionParentsByPaneKey,
  after: SessionParentsByPaneKey
): string[] {
  return before === after
    ? []
    : [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
        (key) => !sameAncestors(before[key], after[key])
      )
}

/** Puts each nested session's ancestors on its own row, never on its sub-agents'. */
export function withSessionParents(
  rows: DashboardAgentRow[],
  parents: SessionParentsByPaneKey
): DashboardAgentRow[] {
  return rows.some((row) => parents[row.paneKey] !== undefined)
    ? rows.map((row) => {
        const sessionParentPaneKeys = parents[row.paneKey]
        return sessionParentPaneKeys ? { ...row, sessionParentPaneKeys } : row
      })
    : rows
}
