import { parseHookPayloadForPrefetch } from '#shared/agent-hook-listener/hook-envelope'
import { isPlainRecord } from '#shared/validation/plain-record'

/** The pane whose main agent just compacted. An automatic compaction changes no status, so no row reports it. */
export function compactedPaneOf(body: unknown): string | undefined {
  if (!isPlainRecord(body) || typeof body.paneKey !== 'string') {
    return undefined
  }
  const { payload: raw } = body
  if (typeof raw === 'string' && !raw.includes('PostCompact')) {
    return undefined
  }
  const payload = typeof raw === 'string' ? parseHookPayloadForPrefetch(body, raw) : raw
  return isPlainRecord(payload) &&
    payload.hook_event_name === 'PostCompact' &&
    payload.agent_id === undefined
    ? body.paneKey.trim() || undefined
    : undefined
}
