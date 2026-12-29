import { FeatureNotAvailableError } from '../ports'

/**
 * An object whose every method rejects with FeatureNotAvailableError.
 * For the large Enterprise interfaces the core only wires up in the Cloud and
 * Enterprise cases of app.ts, which never run in this fork (Community edition).
 */
export function unavailable<T extends object>(feature: string): T {
    return new Proxy({}, {
        get(_target, property) {
            // Not a thenable: returning this object from an async function must not hang.
            if (property === 'then' || typeof property === 'symbol') {
                return undefined
            }
            return async () => {
                throw new FeatureNotAvailableError(`${feature}.${String(property)}`)
            }
        },
    }) as T
}
