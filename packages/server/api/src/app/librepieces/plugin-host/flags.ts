import { FastifyRequest } from 'fastify'
import { flagHooks } from '../../flags/flags.hooks'
import { platformUtils } from '../../platform/platform.utils'
import { enterpriseFlagsHooks } from '../facade/flags/enterprise-flags.hooks'
import { FlagsExtensionPoint, FlagValueResolver } from '../sdk/server'

const overrides: { id: string, value: FlagValueResolver, pluginId: string }[] = []

export const pluginFlags = {
    forPlugin({ pluginId }: { pluginId: string }): FlagsExtensionPoint {
        return {
            override: ({ id, value }) => {
                overrides.push({ id, value, pluginId })
            },
        }
    },

    install(): void {
        flagHooks.set({
            modify: async ({ flags, request }) => {
                const modified = await enterpriseFlagsHooks.modify({ flags, request })
                if (overrides.length === 0) {
                    return modified
                }
                const platformId = await platformIdOf({ request })
                const entries = await Promise.all(overrides.map(async ({ id, value }) => [id, await value({ platformId, current: modified[id] })] as const))
                return { ...modified, ...Object.fromEntries(entries) }
            },
        })
    },
}

async function platformIdOf({ request }: { request: FastifyRequest }): Promise<string | null> {
    return platformUtils.getPlatformIdForRequest(request)
}
