import { FastifyBaseLogger } from 'fastify'

/**
 * A port is a stable, domain-shaped interface between the MIT core and the
 * features that used to live in the Enterprise directories.
 *
 * - The core never talks to a port directly: the facade (src/app/librepieces/facade)
 *   keeps the names upstream expects and translates each call into a port call.
 * - Each port has a default implementation that behaves like the Community
 *   edition. Without any plugin, the server behaves as CE.
 * - A plugin replaces the default with `provide`. Only one provider per port:
 *   the last one wins, and the registry logs the replacement.
 *
 * Port interfaces only use types from @activepieces/shared, @activepieces/core-utils
 * and fastify, so plugins never depend on upstream internals.
 */
export type Port<T> = {
    readonly name: string
    get(log: FastifyBaseLogger): T
    provide(provider: PortProvider<T>, source: string): void
    reset(): void
    readonly providedBy: string | null
}

export type PortProvider<T> = (log: FastifyBaseLogger) => T

export function definePort<T>(name: string, defaultProvider: PortProvider<T>): Port<T> {
    let provider: PortProvider<T> | null = null
    let providedBy: string | null = null
    return {
        name,
        get(log) {
            return (provider ?? defaultProvider)(log)
        },
        provide(newProvider, source) {
            provider = newProvider
            providedBy = source
        },
        reset() {
            provider = null
            providedBy = null
        },
        get providedBy() {
            return providedBy
        },
    }
}

/** Thrown by defaults of features that have no Community behaviour (e.g. agents). */
export class FeatureNotAvailableError extends Error {
    constructor(feature: string) {
        super(`Feature "${feature}" is not available: no plugin provides it`)
        this.name = 'FeatureNotAvailableError'
    }
}
