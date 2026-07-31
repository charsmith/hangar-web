/** Validate URL path components before dispatching to server data functions. */
export function validatePathParams(values: readonly string[]): boolean {
  return values.every((value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value))
}
