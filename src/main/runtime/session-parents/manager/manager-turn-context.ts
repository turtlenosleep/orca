import type {
  StructuredAgentSessionTurnContext,
  StructuredAgentSessionTurnContextPlan
} from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { agentSessionInstructionsContext } from '../../agent-session/records/agent-session-instructions-receipt'
import { createChatOrcaSessionIdResolver } from '../../orchestration/addressing/session-lineage/canonical-orca-session-id'
import { readAgentSessionRecordStore } from '../../orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import type { SessionRoles } from '../../orchestration/db/session-parents/session-roles'
import { MANAGER_ENDED_BRIEF } from './manager-brief'

type ReadPlan = StructuredAgentSessionTurnContext['plan']

function readRoles(db: () => OrchestrationDb | null): SessionRoles | undefined {
  try {
    return db()?.sessionParents.roles
  } catch (error) {
    // The person's message still goes out; the next turn reads the role again.
    console.warn('[session-parents] a session role could not be read', error)
    return undefined
  }
}

/** Changes when a /clear, a rewind or a replaced conversation leaves the agent without what it was told. */
function conversationContext(sessionId: string): string | null {
  const record = readAgentSessionRecordStore()?.getRecord(sessionId)
  return record ? agentSessionInstructionsContext(record) : null
}

/** Puts a manager chat's instructions ahead of its next turn: once, then again whenever its agent may
 *  have lost them (a compaction, a /clear, a rewind, a restart, an input that never ran). */
export function withManagerBrief(
  base: StructuredAgentSessionTurnContext | undefined,
  deps: { db: () => OrchestrationDb | null; brief: () => string }
): StructuredAgentSessionTurnContext {
  // By the chat's own ID, not its /clear root, with the conversation that read them.
  const briefed = new Map<string, string | null>()
  const losses = new Map<string, number>()
  const lost = (sessionId: string): void => {
    briefed.delete(sessionId)
    losses.set(sessionId, (losses.get(sessionId) ?? 0) + 1)
  }

  const ownPlan = (sessionId: string): StructuredAgentSessionTurnContextPlan | null => {
    const roles = readRoles(deps.db)
    const root = roles?.all().size ? createChatOrcaSessionIdResolver()(sessionId) : undefined
    const role = root === undefined ? undefined : roles?.all().get(root)
    if (!roles || root === undefined || role === undefined) {
      briefed.delete(sessionId)
      return null
    }
    if (role === 'ended') {
      return {
        text: MANAGER_ENDED_BRIEF,
        given: () => {
          briefed.delete(sessionId)
          if (roles.all().get(root) === 'ended') {
            roles.remove(root)
          }
        }
      }
    }
    const lossesBefore = losses.get(sessionId)
    const context = conversationContext(sessionId)
    return briefed.get(sessionId) === context
      ? null
      : {
          text: deps.brief(),
          given: () => {
            if (losses.get(sessionId) === lossesBefore) {
              briefed.set(sessionId, context)
            }
          }
        }
  }

  const withOwnPlan =
    (read: ReadPlan | undefined): ReadPlan =>
    async (...args) => {
      const planned = (await read?.(...args)) ?? null
      const own = ownPlan(args[0])
      return own
        ? {
            ...planned,
            text: [own.text, planned?.text].filter(Boolean).join('\n\n'),
            given: (receipt) => {
              planned?.given(receipt)
              own.given(receipt)
            }
          }
        : planned
    }

  return {
    ...base,
    plan: withOwnPlan(base?.plan),
    launchUpdate: withOwnPlan(base?.launchUpdate),
    compacted: (sessionId, held) => {
      lost(sessionId)
      base?.compacted?.(sessionId, held)
    },
    unrun: (sessionId, clientMessageId) => {
      lost(sessionId)
      return base?.unrun?.(sessionId, clientMessageId)
    },
    providerDisconnected: (sessionId) => {
      lost(sessionId)
      base?.providerDisconnected?.(sessionId)
    }
  }
}
