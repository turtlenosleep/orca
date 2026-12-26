import { isPlainRecord } from '../validation/plain-record'

/** Each nested session's pane, with its ancestors' panes from the parent outwards. A closed ancestor
 *  matches no row, so the child shows under the nearest one that is open. */
export type SessionParentsByPaneKey = Record<string, readonly string[]>

/** `byPaneKey` and `managers` are absent when the reader already holds `revision`. */
export type SessionParentsReply = {
  revision: string
  byPaneKey?: SessionParentsByPaneKey
  /** Panes of the sessions the user made managers; older hosts leave it out. */
  managers?: readonly string[]
}

const MAX_NESTED_PANES = 5_000
const MAX_ANCESTOR_PANES = 200
const MAX_PANE_KEY_LENGTH = 512

/** A session's ancestors, parent first; a corrupt loop ends where it would repeat. */
export function sessionAncestors(
  sessionId: string,
  parentOf: ReadonlyMap<string, string>
): string[] {
  const seen = new Set([sessionId])
  const ancestors: string[] = []
  for (
    let parent = parentOf.get(sessionId);
    parent !== undefined && !seen.has(parent);
    parent = parentOf.get(parent)
  ) {
    seen.add(parent)
    ancestors.push(parent)
  }
  return ancestors
}

export function wouldCreateSessionParentCycle(
  sessionId: string,
  parentSessionId: string,
  parentOf: ReadonlyMap<string, string>
): boolean {
  return (
    sessionId === parentSessionId || sessionAncestors(parentSessionId, parentOf).includes(sessionId)
  )
}

const isPaneKey = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_PANE_KEY_LENGTH

/** Another host's reply, bounded; anything malformed reads as no answer. */
export function parseSessionParentsReply(value: unknown): SessionParentsReply | null {
  if (!isPlainRecord(value) || typeof value.revision !== 'string') {
    return null
  }
  if (value.byPaneKey === undefined) {
    return { revision: value.revision }
  }
  if (!isPlainRecord(value.byPaneKey)) {
    return null
  }
  const entries = Object.entries(value.byPaneKey)
    .slice(0, MAX_NESTED_PANES)
    .flatMap(([paneKey, ancestors]): [string, string[]][] =>
      isPaneKey(paneKey) && Array.isArray(ancestors)
        ? [[paneKey, ancestors.filter(isPaneKey).slice(0, MAX_ANCESTOR_PANES)]]
        : []
    )
  return {
    revision: value.revision,
    byPaneKey: Object.fromEntries(entries),
    managers: Array.isArray(value.managers)
      ? value.managers.filter(isPaneKey).slice(0, MAX_NESTED_PANES)
      : []
  }
}
