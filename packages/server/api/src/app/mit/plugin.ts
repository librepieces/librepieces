import { FastifyBaseLogger, FastifyPluginAsync } from 'fastify'
import { EntitySchema } from 'typeorm'
import { LifecycleEvents, LifecycleListener, lifecyclePort, PortMap, PortProvider, ports, PORTS_VERSION } from './ports'

/**
 * A feature built on the ports. It only sees this context, never upstream internals.
 *
 * Plugins are listed in AP_MIT_PLUGINS (comma separated module specifiers, resolved
 * with require) and loaded once at startup, before the database connects.
 */
export type MitPlugin = {
    name: string
    /** Semver range of PORTS_VERSION this plugin was written for, e.g. "^0.1.0". Informational for now. */
    portsVersion: string
    register(ctx: MitPluginContext): void | Promise<void>
}

export type MitPluginContext = {
    readonly portsVersion: string
    readonly log: FastifyBaseLogger
    provide<K extends keyof PortMap>(port: K, provider: PortProvider<PortMap[K]>): void
    on<E extends keyof LifecycleEvents>(event: E, listener: LifecycleListener<E>): void
    /** Fastify routes; the module owns its prefix, as upstream modules do. */
    routes(module: FastifyPluginAsync): void
    /** TypeORM entities for the plugin's own tables (with their own migrations). */
    entities(list: EntitySchema<unknown>[]): void
}

const loaded: LoadedPlugin[] = []

export const mitPlugins = {
    async load({ specifiers, log }: { specifiers: string[], log: FastifyBaseLogger }): Promise<void> {
        for (const specifier of specifiers) {
            const mod = await import(specifier) as { default?: MitPlugin, plugin?: MitPlugin }
            const plugin = mod.default ?? mod.plugin
            if (!plugin) {
                throw new Error(`[mitPlugins] ${specifier} does not export a plugin (default or "plugin")`)
            }
            await this.register(plugin, log)
        }
    },

    async register(plugin: MitPlugin, log: FastifyBaseLogger): Promise<void> {
        const entry: LoadedPlugin = { name: plugin.name, routes: [], entities: [] }
        const ctx: MitPluginContext = {
            portsVersion: PORTS_VERSION,
            log,
            provide(port, provider) {
                const previous = ports[port].providedBy
                if (previous) {
                    log.warn({ port, plugin: { name: plugin.name, replaces: previous } }, '[mitPlugins] Port provider replaced')
                }
                ports[port].provide(provider as never, plugin.name)
            },
            on(event, listener) {
                lifecyclePort.on(event, listener, plugin.name)
            },
            routes(module) {
                entry.routes.push(module)
            },
            entities(list) {
                entry.entities.push(...list)
            },
        }
        await plugin.register(ctx)
        loaded.push(entry)
        log.info({ plugin: { name: plugin.name } }, '[mitPlugins] Plugin registered')
    },

    specifiersFromEnv(): string[] {
        return (process.env.AP_MIT_PLUGINS ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    },

    routes(): FastifyPluginAsync[] {
        return loaded.flatMap((p) => p.routes)
    },

    entities(): EntitySchema<unknown>[] {
        return loaded.flatMap((p) => p.entities)
    },

    list(): string[] {
        return loaded.map((p) => p.name)
    },
}

type LoadedPlugin = { name: string, routes: FastifyPluginAsync[], entities: EntitySchema<unknown>[] }
