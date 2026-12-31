import { apId } from '@activepieces/shared'
import { FastifyBaseLogger, FastifyPluginAsync } from 'fastify'
import { domainHelper } from '../../helper/domain-helper'
import { EncryptedObject, encryptUtils } from '../../helper/encryption'
import { networkUtils } from '../../helper/network-utils'
import { system } from '../../helper/system/system'
import { PluginLogger, PluginRoute, SDK_VERSION, ServerContext, SqlMigration } from '../sdk/server'
import { pluginAccess } from './access'
import { pluginAgents } from './agents'
import { pluginAuth } from './auth'
import { pluginLocalAuthn } from './authn'
import { pluginBrand } from './brand'
import { pluginCache } from './cache'
import { pluginConnections } from './connections'
import { pluginCredentials } from './credentials'
import { pluginDatabase } from './database'
import { pluginDirectory } from './directory'
import { pluginEvents } from './events'
import { pluginFiles } from './files'
import { pluginFlags } from './flags'
import { pluginHooks } from './hooks'
import { pluginHttp } from './http'
import { pluginIdentity } from './identity'
import { InstalledPlugin, installedPlugins } from './installed'
import { pluginJobs } from './jobs'
import { pluginMail } from './mail'
import { pluginOAuth2 } from './oauth2'
import { pluginOutbound } from './outbound'
import { pluginPieces } from './pieces'
import { pluginPlan } from './plan'
import { pluginProjects } from './projects'
import { OLDEST_COMPATIBLE_SDK, sdkRange } from './sdk-range'
import { MountedSocketRoute, pluginSockets } from './sockets'
import { pluginTemplates } from './templates'
import { pluginUsage } from './usage'

const loaded: LoadedPlugin[] = []

export const librePieces = {
    async withPlugins<T>(databaseReady: () => Promise<T>): Promise<T> {
        const log = system.globalLogger()
        pluginEvents.install()
        pluginFlags.install()
        pluginHooks.install()
        pluginBrand.install()
        await loadAll({ log })
        const result = await databaseReady()
        for (const plugin of loaded) {
            await pluginDatabase.migrate({ pluginId: plugin.id, migrations: plugin.migrations, log })
        }
        for (const plugin of loaded) {
            for (const handler of plugin.readyHandlers) {
                await handler()
            }
        }
        pluginJobs.start({ log })
        return result
    },

    routes(): FastifyPluginAsync[] {
        const http = loaded.filter((plugin) => plugin.routes.length > 0).map((plugin) => pluginHttp.module({ pluginId: plugin.id, routes: plugin.routes }))
        const sockets = loaded.flatMap((plugin) => plugin.sockets)
        if (sockets.length === 0) {
            return http
        }
        return [...http, pluginSockets.module({ routes: sockets, log: system.globalLogger() })]
    },

    list(): { id: string, version: string }[] {
        return loaded.map((plugin) => ({ id: plugin.id, version: plugin.version }))
    },
}

async function loadAll({ log }: { log: FastifyBaseLogger }): Promise<void> {
    if (loaded.length > 0) {
        return
    }
    for (const plugin of installedPlugins.list()) {
        if (plugin.serverEntry === null) {
            continue
        }
        if (!sdkRange.satisfies({ version: SDK_VERSION, range: plugin.sdkRange, oldestCompatible: OLDEST_COMPATIBLE_SDK })) {
            throw new Error(`[pluginHost] Plugin ${plugin.id} needs SDK ${plugin.sdkRange}, host provides ${SDK_VERSION}`)
        }
        loaded.push(await register({ plugin, log }))
        log.info({ plugin: { id: plugin.id, version: plugin.version } }, '[pluginHost] Plugin registered')
    }
}

async function register({ plugin, log }: { plugin: InstalledPlugin, log: FastifyBaseLogger }): Promise<LoadedPlugin> {
    const server = installedPlugins.loadServer({ plugin })
    const migrations: SqlMigration[] = []
    const routes: PluginRoute[] = []
    const sockets: MountedSocketRoute[] = []
    const readyHandlers: (() => Promise<void>)[] = []
    const pluginId = plugin.id
    const ctx: ServerContext = {
        sdkVersion: SDK_VERSION,
        plugin: { id: pluginId, version: plugin.version },
        log: pluginLogger({ pluginId, log }),
        host: {
            publicUrl: (params) => networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), params?.path ?? ''),
            frontendUrl: (params) => networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), params?.path ?? ''),
            env: ({ name }) => process.env[name],
        },
        ids: {
            newId: () => apId(),
        },
        database: pluginDatabase.forPlugin({ register: (list) => migrations.push(...list) }),
        secrets: {
            encrypt: async (plain) => JSON.stringify(await encryptUtils.encryptString(plain)),
            decrypt: async (sealed) => encryptUtils.decryptString(EncryptedObject.parse(JSON.parse(sealed))),
        },
        cache: pluginCache.forPlugin({ pluginId }),
        outbound: pluginOutbound.forPlugin(),
        http: {
            route: (route) => routes.push(route),
            websocket: (route) => {
                pluginSockets.validate({ pluginId, route })
                sockets.push(pluginSockets.mount({ pluginId, route }))
            },
        },
        jobs: pluginJobs.forPlugin({ pluginId }),
        events: pluginEvents.forPlugin({ pluginId }),
        mailer: pluginMail.forPlugin({ pluginId, log }),
        plan: pluginPlan.forPlugin({ pluginId }),
        flags: pluginFlags.forPlugin({ pluginId }),
        access: pluginAccess.forPlugin({ pluginId, log }),
        identity: pluginIdentity.forPlugin(),
        auth: pluginAuth.forPlugin({ pluginId, log }),
        directory: pluginDirectory.forPlugin({ pluginId, log }),
        credentials: pluginCredentials.forPlugin({ pluginId, log }),
        pieces: pluginPieces.forPlugin({ pluginId, log }),
        templates: pluginTemplates.forPlugin({ pluginId, log }),
        files: pluginFiles.forPlugin({ pluginId, log }),
        projects: pluginProjects.forPlugin({ pluginId, log }),
        agents: pluginAgents.forPlugin({ pluginId, log }),
        connections: pluginConnections.forPlugin({ pluginId, log }),
        oauth2: pluginOAuth2.forPlugin({ pluginId, log }),
        usage: pluginUsage.forPlugin({ pluginId, log }),
        localAuthn: pluginLocalAuthn.forPlugin({ log }),
        onReady: (handler) => readyHandlers.push(handler),
    }
    await server.register(ctx)
    return { id: plugin.id, version: plugin.version, migrations, routes, sockets, readyHandlers }
}

function pluginLogger({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): PluginLogger {
    const child = log.child({ plugin: { id: pluginId } })
    return {
        debug: (message, data) => child.debug(data ?? {}, message),
        info: (message, data) => child.info(data ?? {}, message),
        warn: (message, data) => child.warn(data ?? {}, message),
        error: (message, data) => child.error(data ?? {}, message),
    }
}

type LoadedPlugin = {
    id: string
    version: string
    migrations: SqlMigration[]
    routes: PluginRoute[]
    sockets: MountedSocketRoute[]
    readyHandlers: (() => Promise<void>)[]
}
