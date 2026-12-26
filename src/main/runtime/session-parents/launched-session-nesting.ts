import type {
  AgentLaunchOutcome,
  AgentLaunchResult
} from '../../../shared/agent-launch/contracts/agent-launch-intent'
import { errorMessage } from '../../../shared/errors/error-message'
import type { OrcaRuntimeService } from '../orca-runtime'
import { sessionParentsOf } from './runtime-session-parents'

type Link = { undo: () => void } | { failure: string }

/** Nests one launch's session once its surface exists, and takes the link back if the launch fails. */
export function nestLaunchedSession(
  runtime: OrcaRuntimeService,
  parentSessionId: string | undefined,
  owesResult: boolean
): {
  published(outcome: AgentLaunchOutcome): void
  settled(launch: Promise<AgentLaunchResult>): Promise<AgentLaunchResult>
} {
  let linking: Promise<Link> | undefined
  return {
    published(outcome) {
      if (parentSessionId !== undefined) {
        linking = link(runtime, outcome, parentSessionId, owesResult)
      }
    },
    async settled(launch) {
      let result: AgentLaunchResult
      try {
        result = await launch
      } catch (error) {
        const linked = await linking
        if (linked && 'undo' in linked) {
          linked.undo()
        }
        throw error
      }
      const linked = await linking
      return linked && 'failure' in linked
        ? { ...result, warning: [result.warning, linked.failure].filter(Boolean).join(' ') }
        : result
    }
  }
}

async function link(
  runtime: OrcaRuntimeService,
  outcome: AgentLaunchOutcome,
  parentSessionId: string,
  owesResult: boolean
): Promise<Link> {
  try {
    return {
      undo: await sessionParentsOf(runtime).linkLaunched(outcome, parentSessionId, owesResult)
    }
  } catch (error) {
    // The agent is already running; losing its place in the list must not stop it.
    console.warn('[session-parents] a launched session was not nested', error)
    return {
      failure: `The session started, but Orca could not nest it under its parent: ${errorMessage(error)}`
    }
  }
}
