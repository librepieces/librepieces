import { FastifyBaseLogger, FastifyPluginAsync } from 'fastify'
import { domainHelper } from '../../helper/domain-helper'
import { EncryptedObject, encryptUtils } from '../../helper/encryption'
import { networkUtils } from '../../helper/network-utils'
import { system } from '../../helper/system/system'
import { PluginLogger, PluginRoute, SDK_VERSION, ServerContext, SqlMigration } from '../sdk/server'
import { pluginDatabase } from './database'
import { pluginEvents } from './events'
import { pluginHttp } from './http'
import { InstalledPlugin, installedPlugins } from './installed'
import { pluginMail } from './mail'
import { sdkRange } from './sdk-range'

const loaded: LoadedPlugin[] = []

export const librePieces = {
    async withPlugins<T>(databaseReady: () => Promise<T>): Promise<T> {
        const log = system.globalLogger()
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
        return result
    },

    routes(): FastifyPluginAsync[] {
        return loaded.filter((plugin) => plugin.routes.length > 0).map((plugin) => pluginHttp.module({ pluginId: plugin.id, routes: plugin.routes }))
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
        if (!sdkRange.satisfies({ version: SDK_VERSION, range: plugin.sdkRange })) {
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
    const readyHandlers: (() => Promise<void>)[] = []
    const ctx: ServerContext = {
        sdkVersion: SDK_VERSION,
        plugin: { id: plugin.id, version: plugin.version },
        log: pluginLogger({ pluginId: plugin.id, log }),
        host: {
            publicUrl: (params) => networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), params?.path ?? ''),
        },
        database: pluginDatabase.forPlugin({ register: (list) => migrations.push(...list) }),
        secrets: {
            encrypt: async (plain) => JSON.stringify(await encryptUtils.encryptString(plain)),
            decrypt: async (sealed) => encryptUtils.decryptString(EncryptedObject.parse(JSON.parse(sealed))),
        },
        http: {
            route: (route) => routes.push(route),
        },
        mailer: {
            provide: (mailer) => pluginMail.provide({ pluginId: plugin.id, mailer }),
        },
        events: pluginEvents.forPlugin({ pluginId: plugin.id }),
        onReady: (handler) => readyHandlers.push(handler),
    }
    await server.register(ctx)
    return { id: plugin.id, version: plugin.version, migrations, routes, readyHandlers }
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
    readyHandlers: (() => Promise<void>)[]
}
