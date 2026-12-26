import { ORCA_SESSION_ADDRESS_PREFIX } from '../agent-session/identity/orca-session-address-prefix'

/** Whom `--to parent`, `--to children` or `--to child:<orca_session_id>` names, seen from the sender. */
export type SessionRelativeAddress =
  | { kind: 'parent' }
  | { kind: 'children' }
  | { kind: 'child'; sessionId: string }

const CHILD_PREFIX = 'child:'

export function parseSessionRelativeAddress(
  to: string | undefined
): SessionRelativeAddress | undefined {
  if (to === 'parent' || to === 'children') {
    return { kind: to }
  }
  if (!to?.startsWith(CHILD_PREFIX)) {
    return undefined
  }
  const id = to.slice(CHILD_PREFIX.length).trim()
  return {
    kind: 'child',
    sessionId: id.startsWith(ORCA_SESSION_ADDRESS_PREFIX)
      ? id.slice(ORCA_SESSION_ADDRESS_PREFIX.length)
      : id
  }
}
