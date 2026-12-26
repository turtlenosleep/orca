import type {
  AgentListRolesResult,
  AgentSetRoleResult
} from '#shared/agent-conversations/agent-conversation-contracts'
import { readCallerPaneKey } from '#shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { ORCA_SESSION_ADDRESS_PREFIX } from '#shared/agent-session/identity/orca-session-address-prefix'
import { readInjectedAgentSessionId } from '#shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { SESSION_ROLES, type SessionRole } from '#shared/session-hierarchy/session-manager'
import { getPresentStringFlag, getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { normalizeAgentReference } from '../tab-reference/copied-tab-reference'
import { callerSessionId } from './agent-launch-parent'

export const AGENT_ROLE_HANDLERS: Record<string, CommandHandler> = {
  'agent role set': async ({ flags, client, json }) => {
    const given = getRequiredStringFlag(flags, 'role')
    const role = SESSION_ROLES.find((known) => known === given)
    if (!role) {
      throw new RuntimeClientError(
        'invalid_argument',
        `The role must be one of: ${SESSION_ROLES.join(', ')}.`
      )
    }
    await changeRole(flags, client, json, role)
  },
  'agent role rm': async ({ flags, client, json }) => changeRole(flags, client, json, null),
  'agent role list': async ({ client, json }) => {
    const result = await callRoles<AgentListRolesResult>(client, 'agent.listRoles')
    printResult(result, json, ({ roles }) =>
      roles.length === 0
        ? 'No session has a role.'
        : roles
            .map(({ orcaSessionId, role, title, workspace }) =>
              [
                `${role} · ${workspace ?? 'closed'}${title ? ` · ${title}` : ''}`,
                `  id: ${ORCA_SESSION_ADDRESS_PREFIX}${orcaSessionId}`
              ].join('\n')
            )
            .join('\n\n')
    )
  }
}

async function changeRole(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  json: boolean,
  role: SessionRole | null
): Promise<void> {
  const id = await targetSession(flags, client)
  const result = await callRoles<AgentSetRoleResult>(client, 'agent.setRole', { id, role })
  printResult(result, json, ({ orcaSessionId }) =>
    role
      ? `${ORCA_SESSION_ADDRESS_PREFIX}${orcaSessionId} is now a ${role}. It gets the ${role}'s instructions with its next turn.`
      : `${ORCA_SESSION_ADDRESS_PREFIX}${orcaSessionId} has no role now.`
  )
}

/** `--session`, else the session this runs in. An agent may change only its own role; the user picks any. */
async function targetSession(
  flags: Map<string, string | boolean>,
  client: RuntimeClient
): Promise<string> {
  const named = getPresentStringFlag(flags, 'session')
  if (named === undefined) {
    return callerSessionId(client, 'agent role without --session')
  }
  const id = normalizeAgentReference(named)
  const caller =
    client.isRemote || !(readInjectedAgentSessionId() || readCallerPaneKey(process.env))
      ? undefined
      : await callerSessionId(client, '--session').catch(() => undefined)
  if (caller !== undefined && bareId(id) !== bareId(caller)) {
    throw new RuntimeClientError(
      'invalid_argument',
      "An agent can change only its own session's role, and only when the user asks for it. For another session, ask the user to right-click it in the sidebar."
    )
  }
  return id
}

const bareId = (id: string): string =>
  id.startsWith(ORCA_SESSION_ADDRESS_PREFIX) ? id.slice(ORCA_SESSION_ADDRESS_PREFIX.length) : id

async function callRoles<TResult>(client: RuntimeClient, method: string, params?: unknown) {
  return client.call<TResult>(method, params).catch((error: unknown) => {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This Orca host has no session roles yet. Update Orca on that host to use them.'
      )
    }
    throw error
  })
}
