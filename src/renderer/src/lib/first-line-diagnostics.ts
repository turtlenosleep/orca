/** Throwaway: collects notes only when a test put an array on the window. */
export function noteFirstLine(...note: unknown[]): void {
  const log: unknown = Reflect.get(globalThis, '__diag')
  if (Array.isArray(log)) {
    log.push([Date.now(), ...note])
  }
}
