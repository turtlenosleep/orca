export type PassOnDirection = 'parent' | 'child'

export type PassOnModalData = { paneKey: string; direction: PassOnDirection }

export function readPassOnModalData(data: Record<string, unknown>): PassOnModalData | null {
  const { paneKey, direction } = data
  return typeof paneKey === 'string' && (direction === 'parent' || direction === 'child')
    ? { paneKey, direction }
    : null
}
