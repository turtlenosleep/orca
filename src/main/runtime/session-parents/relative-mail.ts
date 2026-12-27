import {
  AGENT_CONVERSATION_REFUSAL_CODES as CODES,
  type AgentPassOnResult
} from '#shared/agent-conversations/agent-conversation-contracts'
import { resolveAgentConversation } from '../agent-conversations/agent-conversation-address'
import { agentConversationPlaces } from '../agent-conversations/agent-conversation-list'
import { AgentConversationRefusal } from '../agent-conversations/agent-conversation-refusal'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { MessageInsert } from '../orchestration/db/messages/message-insert'
import type { MessageRow } from '../orchestration/db/orchestration-records'
import { resolveBareOrchestrationRecipient } from '../rpc/methods/orchestration/messaging/recipient-routing'
import { sendDeliveryHoldWarning } from '../rpc/methods/orchestration/messaging/send-delivery-hold'
import { openSessionAddress, sessionRelatives } from './session-relatives'

/** Closes work handed to a child, whose last reply reaches the parent without a mail of its own. */
export const CHILD_WORK_NOTE =
  'Orca sends your last reply to your parent session when you finish. Reply to this message only to ask something first.'

/** The mailbox an open session reads, with the Run it belongs to; null while mail can't reach it. */
export function sessionMailbox(
  runtime: OrcaRuntimeService,
  sessionId: string
): { to: string; runId: string | undefined } | null {
  const handle = openSessionAddress(runtime, sessionId)
  const recipient =
    handle &&
    resolveBareOrchestrationRecipient({
      runtime,
      db: runtime.getOrchestrationDb(),
      handle,
      noSenderToRefuse: true
    })
  return recipient && recipient.ok ? { to: recipient.to, runId: recipient.runId } : null
}

/** Stores one mail per session, all or none; the caller wakes the readers. */
export function storeSessionMail(
  runtime: OrcaRuntimeService,
  sessionIds: readonly string[],
  mail: Omit<MessageInsert, 'id' | 'to' | 'runId' | 'addressedSession' | 'delegation'>
): MessageRow[] {
  const mailboxes = sessionIds.map((sessionId) => {
    const mailbox = sessionMailbox(runtime, sessionId)
    if (!mailbox) {
      throw new AgentConversationRefusal(
        CODES.unavailable,
        `Agent ${sessionId} isn't open here, so mail can't reach it. Open it in Orca first. Nothing was sent.`
      )
    }
    return { ...mailbox, addressedSession: sessionId }
  })
  return runtime
    .getOrchestrationDb()
    .messages.insertMessages(
      mailboxes.map((mailbox) => ({ ...mail, ...mailbox, delegation: false }))
    )
}

/** The sidebar's "Send to Parent" and "Send to Child": the user passes text on in a session's name. */
export async function passOnToRelatives(
  runtime: OrcaRuntimeService,
  request: { id: string; to: readonly string[]; text: string }
): Promise<AgentPassOnResult> {
  const from = await resolveAgentConversation(runtime, request.id)
  const resolved = await Promise.all(request.to.map((id) => resolveAgentConversation(runtime, id)))
  const targets = [...new Set(resolved.map(({ orcaSessionId }) => orcaSessionId))]
  const [place] = await agentConversationPlaces(runtime, runtime.parts.sessions, from)
  const sender = openSessionAddress(runtime, from.orcaSessionId)
  const { parent, children } = sessionRelatives(runtime, from.orcaSessionId)
  const toChildren = targets.every((id) => children.includes(id))
  if (!sender || !(toChildren || targets.every((id) => id === parent))) {
    throw new AgentConversationRefusal(
      CODES.unavailable,
      'These sessions are no longer parent and child, or one of them is closed. Nothing was sent.'
    )
  }
  const name = place?.title ? ` "${place.title}"` : ''
  const messages = storeSessionMail(runtime, targets, {
    from: sender,
    subject: `The user passed this on from your ${toChildren ? 'parent' : 'child'} session${name}`,
    body: toChildren ? `${request.text}\n\n${CHILD_WORK_NOTE}` : request.text
  })
  for (const message of messages) {
    runtime.notifyMessageArrived(message.to_handle, message.type)
  }
  const db = runtime.getOrchestrationDb()
  const holds = await Promise.all(
    messages.map((message) => sendDeliveryHoldWarning(runtime, db, message.to_handle))
  )
  return { sent: messages.length, held: holds.filter((hold) => hold !== null).length }
}
