import type { AgentSetRoleResult } from '#shared/agent-conversations/agent-conversation-contracts'
import { SESSION_ROLE_NOTICE_SENDER } from '#shared/orchestration/mailbox/background-wake-sender'
import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '#shared/agent-conversations/agent-conversation-contracts'
import type { SessionRole, SessionRoleRow } from '#shared/session-hierarchy/session-manager'
import { agentHookServer } from '../../../agent-hooks/server/agent-hook-server'
import { resolveAgentConversation } from '../../agent-conversations/agent-conversation-address'
import { agentConversationPlaces } from '../../agent-conversations/agent-conversation-list'
import { AgentConversationRefusal } from '../../agent-conversations/agent-conversation-refusal'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { sessionMailbox } from '../relative-mail'
import { sessionParentsOf } from '../runtime-session-parents'
import { managerBrief, MANAGER_ENDED_BRIEF } from './manager-brief'

/** Gives a session a role, or takes it back. A chat hears of it with its next turn, a terminal by mail. */
export async function setSessionRole(
  runtime: OrcaRuntimeService,
  request: { id: string; role: SessionRole | null }
): Promise<AgentSetRoleResult> {
  const { orcaSessionId, kind } = await resolveAgentConversation(runtime, request.id)
  const parents = sessionParentsOf(runtime)
  const { roles } = await parents.createStore()
  const result = { orcaSessionId, role: request.role }
  if (roles.isManager(orcaSessionId) === (request.role === 'manager')) {
    return result
  }
  if (kind === 'terminal' && request.role && !sessionMailbox(runtime, orcaSessionId)) {
    throw new AgentConversationRefusal(
      CODES.unavailable,
      "This terminal agent isn't open, so Orca can't give it the manager's instructions. Reopen it and try again."
    )
  }
  if (request.role) {
    roles.set(orcaSessionId, request.role)
  } else if (kind === 'chat') {
    roles.set(orcaSessionId, 'ended')
  } else {
    roles.remove(orcaSessionId)
  }
  parents.onChanged()
  if (kind === 'terminal') {
    mailTerminalManager(runtime, orcaSessionId, request.role !== null)
  }
  return result
}

export async function listSessionRoles(runtime: OrcaRuntimeService): Promise<SessionRoleRow[]> {
  const managers = sessionParentsOf(runtime).store()?.roles.managers() ?? []
  return Promise.all(
    managers.map(async (orcaSessionId): Promise<SessionRoleRow> => {
      const place = await resolveAgentConversation(runtime, orcaSessionId)
        .then((resolved) => agentConversationPlaces(runtime, runtime.parts.sessions, resolved))
        .then(([first]) => first)
        .catch(() => undefined)
      return {
        orcaSessionId,
        role: 'manager',
        ...(place?.title ? { title: place.title } : {}),
        ...(place ? { workspace: place.workspace } : {})
      }
    })
  )
}

/** A terminal takes no text ahead of its turns, so its instructions come again by mail after a /clear or a compaction. */
export function followTerminalManagers(runtime: OrcaRuntimeService): void {
  const parents = sessionParentsOf(runtime)
  parents.onManagerCleared = (sessionId) => {
    // Let the hook that named the new conversation finish first.
    setImmediate(() => mailTerminalManager(runtime, sessionId, true))
  }
  agentHookServer.subscribeCompactions((paneKey) => {
    const roles = parents.store()?.roles
    const sessionId = roles?.managers().length ? parents.sessionOfPane(paneKey) : undefined
    if (sessionId && roles?.isManager(sessionId)) {
      mailTerminalManager(runtime, sessionId, true)
    }
  })
}

function mailTerminalManager(
  runtime: OrcaRuntimeService,
  sessionId: string,
  isManager: boolean
): void {
  try {
    const mailbox = sessionMailbox(runtime, sessionId)
    if (!mailbox) {
      return
    }
    const message = runtime.getOrchestrationDb().messages.insertMessage({
      ...mailbox,
      from: SESSION_ROLE_NOTICE_SENDER,
      subject: isManager
        ? "This session is a manager: read the manager's rules"
        : 'This session is no longer a manager',
      body: isManager
        ? managerBrief(runtime.parts.orchestration.getManagerMaxRunningChildren())
        : MANAGER_ENDED_BRIEF
    })
    runtime.notifyMessageArrived(message.to_handle, message.type)
  } catch (error) {
    console.warn("[session-parents] a manager's instructions were not mailed", error)
  }
}
