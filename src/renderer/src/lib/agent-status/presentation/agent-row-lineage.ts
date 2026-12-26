import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { buildAgentRowLineageTree } from './agent-row-lineage-model'

export type AgentRowLineagePresentation = {
  depth: number
  parentPaneKey?: string
  isFirstSibling: boolean
  isLastSibling: boolean
  childCount: number
  /** Some children are sessions the user nested here, not agents this one dispatched. */
  nestsSessions?: true
}

export type DashboardAgentRowWithLineage = DashboardAgentRow & {
  lineage: AgentRowLineagePresentation
}

const ROOT_LINEAGE: AgentRowLineagePresentation = {
  depth: 0,
  isFirstSibling: true,
  isLastSibling: true,
  childCount: 0
}

export function applyAgentRowLineage(rows: DashboardAgentRow[]): DashboardAgentRowWithLineage[] {
  if (rows.length <= 1) {
    return rows.map((row) => ({ ...row, lineage: ROOT_LINEAGE }))
  }

  const { rootRows, childrenByParentPaneKey, childPaneKeys } = buildAgentRowLineageTree(rows)

  if (childPaneKeys.size === 0) {
    return rows.map((row) => ({ ...row, lineage: ROOT_LINEAGE }))
  }

  const ordered: DashboardAgentRowWithLineage[] = []
  const emitted = new Set<string>()
  const emitRow = (row: DashboardAgentRow, lineage: AgentRowLineagePresentation): boolean => {
    if (emitted.has(row.paneKey)) {
      return false
    }
    emitted.add(row.paneKey)
    ordered.push({ ...row, lineage })
    return true
  }

  const emitSubtree = (row: DashboardAgentRow, lineage: AgentRowLineagePresentation): void => {
    const children = childrenByParentPaneKey.get(row.paneKey) ?? []
    const nestsSessions = children.some((child) =>
      child.sessionParentPaneKeys?.includes(row.paneKey)
    )
    if (
      !emitRow(row, {
        ...lineage,
        childCount: children.length,
        ...(nestsSessions ? { nestsSessions } : {})
      })
    ) {
      return
    }
    children.forEach((child, index) => {
      emitSubtree(child, {
        depth: lineage.depth + 1,
        parentPaneKey: row.paneKey,
        isFirstSibling: index === 0,
        isLastSibling: index === children.length - 1,
        childCount: 0
      })
    })
  }

  for (const row of rootRows) {
    emitSubtree(row, ROOT_LINEAGE)
  }

  for (const row of rows) {
    emitRow(row, ROOT_LINEAGE)
  }

  return ordered
}

export function dashboardCardParentPaneKey(row: DashboardAgentRow): string | undefined {
  const directParentPaneKey = row.entry.orchestration?.parentPaneKey
  return (
    row.lineage?.parentPaneKey ??
    (directParentPaneKey === row.paneKey ? undefined : directParentPaneKey)
  )
}
