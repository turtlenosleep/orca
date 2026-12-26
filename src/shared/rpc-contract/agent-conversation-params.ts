import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { AGENT_STATUS_STATES } from '../agent-status/contracts/agent-status-types'
import {
  AGENT_READ_MAX_LIMIT,
  AGENT_WAIT_MAX_MS
} from '../agent-conversations/agent-conversation-contracts'
import { isOrchestrationRetryRequestId } from '../orchestration/orchestration-retry-request-id'
import { SESSION_ROLES } from '../session-hierarchy/session-manager'
import { requiredString } from './rpc-param-primitives'

// Not strict: a newer CLI's filters must not break an older host's list.
export const AgentListParams = lazyZodSchema(() =>
  z.object({
    worktreeId: z.string().min(1).optional(),
    state: z.enum(AGENT_STATUS_STATES).optional()
  })
)

export const AgentShowParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID')
  })
)

export const AgentReadParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    limit: z.number().int().positive().max(AGENT_READ_MAX_LIMIT).optional()
  })
)

export const AgentSendParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    text: requiredString('Missing message text'),
    /** Steer the running turn instead of queueing behind it. */
    now: z.boolean().optional()
  })
)

/** Session IDs of `id`'s open parent, or of its open children. */
export const AgentPassOnParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    to: z.array(z.string().min(1).max(512)).min(1).max(100),
    text: requiredString('Missing message text')
  })
)

/** Null takes the role back. */
export const AgentSetRoleParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    role: z.enum(SESSION_ROLES).nullable()
  })
)

export const AgentWaitParams = lazyZodSchema(() =>
  z.object({
    requestId: z
      .string()
      .refine(
        isOrchestrationRetryRequestId,
        'The receipt is the request ID `orca agent send` printed'
      ),
    timeoutMs: z.number().int().positive().max(AGENT_WAIT_MAX_MS).optional()
  })
)
