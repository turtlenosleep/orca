import { botOfSession } from '../../bots/chats/bot-session-tabs'
import { resolveAgentConversation } from '../agent-conversations/agent-conversation-address'
import { AgentConversationRefusal } from '../agent-conversations/agent-conversation-refusal'
import type { OrcaRuntimeService } from '../orca-runtime'
import { OrchestrationError } from '../orchestration/orchestration-error'

/** The session a launch nests under, refused before anything is created. */
export async function resolveSessionParent(
  runtime: OrcaRuntimeService,
  launch: { parentSessionId?: string; reuseTerminal?: unknown }
): Promise<string | undefined> {
  if (launch.parentSessionId === undefined) {
    return undefined
  }
  if (launch.reuseTerminal) {
    throw new OrchestrationError(
      'session_parent_needs_new_session',
      'A parent can be set only for a new session, not for a terminal that is already open.'
    )
  }
  const { orcaSessionId } = await resolveAgentConversation(runtime, launch.parentSessionId).catch(
    (error: unknown) => {
      // The launch ledger keeps the words of this error type, so a replay refuses the same way.
      throw error instanceof AgentConversationRefusal
        ? new OrchestrationError(error.code, error.message)
        : error
    }
  )
  if (botOfSession(runtime.bots, orcaSessionId)) {
    throw new OrchestrationError(
      'session_parent_is_bot_chat',
      "A bot's chat can't be the parent of another session."
    )
  }
  return orcaSessionId
}
