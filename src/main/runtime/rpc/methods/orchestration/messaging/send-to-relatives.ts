import type { z } from 'zod'
import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '../../../../../../shared/agent-conversations/agent-conversation-contracts'
import { isDispatchMutationMessageType } from '../../../../../../shared/rpc-contract/orchestration/orchestration-params'
import {
  parseSessionRelativeAddress,
  type SessionRelativeAddress
} from '../../../../../../shared/session-hierarchy/session-relative-address'
import { resolveAgentConversation } from '../../../../agent-conversations/agent-conversation-address'
import { AgentConversationRefusal } from '../../../../agent-conversations/agent-conversation-refusal'
import type {
  MessagePriority,
  MessageType
} from '../../../../orchestration/db/orchestration-records'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { CHILD_WORK_NOTE, storeSessionMail } from '../../../../session-parents/relative-mail'
import { sessionParentsOf } from '../../../../session-parents/runtime-session-parents'
import { openSessionAddress, sessionRelatives } from '../../../../session-parents/session-relatives'
import type { RpcContext } from '../../../core'
import { exposeMessages } from './mailbox-message-receipt'
import { recordReceiptBeforeNudge } from './mutation-replay-nudge'
import type { SendParams } from './send-params'

type SendInput = z.infer<typeof SendParams>

const NOTHING_SENT = { effectsApplied: false } as const

type Send = (params: SendInput, ctx: RpcContext) => Promise<unknown>

/** Turns `--to parent|children|child:<id>` into the sessions it names here, once `route` keeps the mail on this host. */
export function withRelativeMail(route: (send: Send) => Send, send: Send): Send {
  return route(async (params, ctx) => {
    const relative = parseSessionRelativeAddress(params.to)
    if (!relative) {
      return await send(params, ctx)
    }
    if (isDispatchMutationMessageType(params.type)) {
      throw new OrchestrationError(
        'invalid_argument',
        `--type ${params.type} reports on a Dispatch; send it without --to. Nothing was sent.`,
        NOTHING_SENT
      )
    }
    const sender = senderSession(params, ctx)
    if (relative.kind === 'children') {
      return sendToChildren(params, ctx, sender)
    }
    const to = openSessionAddress(ctx.runtime, await relativeSession(relative, ctx, sender))
    if (!to) {
      throw new AgentConversationRefusal(
        CODES.unavailable,
        `Your ${relative.kind} session isn't open here, so mail can't reach it. Nothing was sent.`
      )
    }
    return await send(
      { ...params, to, ...(relative.kind === 'child' ? { body: childWork(params.body) } : {}) },
      ctx
    )
  })
}

function childWork(body: string | undefined): string {
  return body ? `${body}\n\n${CHILD_WORK_NOTE}` : CHILD_WORK_NOTE
}

function senderSession(params: SendInput, { runtime, orchestrationCaller }: RpcContext): string {
  const { from, senderPaneKey } = params
  const sessionId =
    orchestrationCaller?.orcaSessionId ??
    (from === undefined
      ? undefined
      : sessionParentsOf(runtime).sessionOfAddress(from, senderPaneKey))
  if (!sessionId) {
    throw new OrchestrationError(
      'invalid_argument',
      `--to ${params.to} works only from an agent's own session, once that agent has an Orca session ID. Nothing was sent.`,
      NOTHING_SENT
    )
  }
  return sessionId
}

async function relativeSession(
  relative: Exclude<SessionRelativeAddress, { kind: 'children' }>,
  { runtime }: RpcContext,
  sender: string
): Promise<string> {
  const named =
    relative.kind === 'child'
      ? (await resolveAgentConversation(runtime, relative.sessionId)).orcaSessionId
      : undefined
  const { parent, children } = sessionRelatives(runtime, sender)
  if (named !== undefined ? children.includes(named) : parent !== undefined) {
    return named ?? parent!
  }
  throw new OrchestrationError(
    'invalid_argument',
    named === undefined
      ? 'This session has no open parent session. Nothing was sent.'
      : `Agent ${named} is not an open child of this session; \`orca agent show <id>\` lists a session's children. Nothing was sent.`,
    NOTHING_SENT
  )
}

function sendToChildren(params: SendInput, ctx: RpcContext, sender: string): unknown {
  const { runtime } = ctx
  const { children } = sessionRelatives(runtime, sender)
  if (children.length === 0) {
    throw new OrchestrationError(
      'invalid_argument',
      'This session has no open child sessions. Nothing was sent.',
      NOTHING_SENT
    )
  }
  const messages = storeSessionMail(runtime, children, {
    from: params.from ?? openSessionAddress(runtime, sender) ?? sender,
    subject: params.subject,
    body: childWork(params.body),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: SendParams admits only these words.
    type: params.type as MessageType | undefined,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: SendParams admits only these words.
    priority: params.priority as MessagePriority | undefined,
    threadId: params.threadId,
    payload: params.payload,
    senderPaneKey: params.senderPaneKey
  })
  const receipt = { messages: exposeMessages(messages), recipients: messages.length }
  return recordReceiptBeforeNudge(ctx.recordMutationReceipt, receipt, () => {
    for (const message of messages) {
      runtime.notifyMessageArrived(message.to_handle, message.type)
    }
  })
}
