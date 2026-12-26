import type {
  AgentListResult,
  AgentShowResult
} from '#shared/agent-conversations/agent-conversation-contracts'
import { readCallerPaneKey } from '#shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { readInjectedAgentSessionId } from '#shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { getRequiredStringFlag } from '../arguments/flags'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { normalizeAgentReference } from '../tab-reference/copied-tab-reference'

export type CliParentSession = {
  sessionId: string
  /** The parent's workspace while it is open. */
  worktreeId?: string
  /** `--parent self`: the calling agent hands the work over, so it is told the result. */
  isCaller: boolean
}

/** The session `--parent` names; `self` is the one this command runs in. */
export async function readCliParentSession(
  flags: Map<string, string | boolean>,
  client: RuntimeClient
): Promise<CliParentSession | undefined> {
  if (!flags.has('parent')) {
    return undefined
  }
  const given = getRequiredStringFlag(flags, 'parent')
  const id =
    given === 'self'
      ? await callerSessionId(client, '--parent self')
      : normalizeAgentReference(given)
  const { result } = await client.call<AgentShowResult>('agent.show', { id })
  return {
    sessionId: result.orcaSessionId,
    worktreeId: result.places[0]?.worktreeId,
    isCaller: given === 'self'
  }
}

/** The session this command runs in; `asked` is how the command named it. */
export async function callerSessionId(client: RuntimeClient, asked: string): Promise<string> {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${asked} names a session on this computer, so it can't be used with a remote host. Pass that host's Orca session ID from \`orca agent list --environment <host>\`.`
    )
  }
  const chatSessionId = readInjectedAgentSessionId()
  if (chatSessionId) {
    return chatSessionId
  }
  const paneKey = readCallerPaneKey(process.env)
  if (!paneKey) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${asked} works only inside an Orca session. Pass an Orca session ID from \`orca agent list\`.`
    )
  }
  const { agents } = (await client.call<AgentListResult>('agent.list', {})).result
  const sessionId = agents.find((agent) => agent.paneKey === paneKey)?.orcaSessionId
  if (!sessionId) {
    throw new RuntimeClientError(
      'agent_unknown',
      "This terminal's agent has no Orca session ID yet, so nothing can name it. Try again after its first turn."
    )
  }
  return sessionId
}
