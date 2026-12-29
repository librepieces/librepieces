import { PrincipalType } from '@activepieces/shared'
import { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { FastifyRouteSecurity, securityAccess } from '../../core/security/authorization/fastify-security'
import { PluginPrincipal, PluginRequest, PluginRoute, RouteAccess } from '../sdk/server'

export const pluginHttp = {
    module({ pluginId, routes }: { pluginId: string, routes: PluginRoute[] }): FastifyPluginAsync {
        return async (app) => {
            await app.register(async (scope) => {
                for (const route of routes) {
                    scope.route({
                        method: route.method,
                        url: route.path,
                        config: { security: security({ access: route.access }) },
                        handler: async (request, reply) => {
                            const response = await route.handler(toPluginRequest({ request }))
                            return reply.status(response.status ?? 200).send(response.body ?? null)
                        },
                    })
                }
            }, { prefix: `/v1/plugins/${pluginId}` })
        }
    },
}

function security({ access }: { access: RouteAccess }): FastifyRouteSecurity {
    switch (access) {
        case 'platform-admin':
            return securityAccess.platformAdminOnly([PrincipalType.USER])
        case 'platform-user':
            return securityAccess.publicPlatform([PrincipalType.USER])
        case 'public':
            return securityAccess.public()
    }
}

function toPluginRequest({ request }: { request: FastifyRequest }): PluginRequest {
    return {
        params: stringRecord({ value: request.params }),
        query: stringRecord({ value: request.query }),
        body: request.body ?? null,
        principal: principalOf({ request }),
    }
}

function principalOf({ request }: { request: FastifyRequest }): PluginPrincipal | null {
    const principal = request.principal
    if (principal === undefined || principal === null || principal.type !== PrincipalType.USER) {
        return null
    }
    return { userId: principal.id, platformId: principal.platform.id }
}

function stringRecord({ value }: { value: unknown }): Record<string, string> {
    if (typeof value !== 'object' || value === null) {
        return {}
    }
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => typeof entry === 'string' ? [[key, entry]] : []))
}
