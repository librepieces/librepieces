import { Permission } from '@activepieces/core-utils'
import { isNil, Principal, PrincipalType } from '@activepieces/shared'
import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { EntitySchema } from 'typeorm'
import { FastifyRouteSecurity, securityAccess } from '../../core/security/authorization/fastify-security'
import { EntitySourceType, ProjectResource, ProjectResourceType } from '../../core/security/authorization/common'
import { databaseConnection } from '../../database/database-connection'
import { isPluginError, PluginPrincipal, PluginRequest, PluginResponse, PluginRoute, PrincipalKind, ProjectIdSource, RouteAccess } from '../sdk/server'

export const pluginHttp = {
    module({ pluginId, routes }: { pluginId: string, routes: PluginRoute[] }): FastifyPluginAsync {
        return async (app) => {
            const pluginRoutes = routes.filter((route) => (route.mount ?? 'plugin') === 'plugin')
            const apiRoutes = routes.filter((route) => route.mount === 'api')
            await app.register(async (scope) => registerAll({ scope, pluginId, routes: pluginRoutes }), { prefix: `/v1/plugins/${pluginId}` })
            await app.register(async (scope) => registerAll({ scope, pluginId, routes: apiRoutes }), { prefix: '/v1' })
        }
    },

    principalOf({ request }: { request: FastifyRequest }): PluginPrincipal | null {
        return toPluginPrincipal({ principal: request.principal, projectId: request.projectId ?? null })
    },

    toPluginRequest({ request }: { request: FastifyRequest }): PluginRequest {
        return {
            params: stringRecord({ value: request.params }),
            query: queryRecord({ value: request.query }),
            body: request.body ?? null,
            rawBody: rawBodies.get(request) ?? null,
            headers: headerRecord({ value: request.headers }),
            ip: request.ip,
            principal: pluginHttp.principalOf({ request }),
        }
    },
}

const rawBodies = new WeakMap<FastifyRequest, string>()

function registerAll({ scope, pluginId, routes }: { scope: Parameters<FastifyPluginAsync>[0], pluginId: string, routes: PluginRoute[] }): void {
    const contentTypes = new Set(routes.flatMap((route) => route.bodyContentTypes ?? []))
    for (const contentType of contentTypes) {
        if (scope.hasContentTypeParser(contentType)) {
            scope.removeContentTypeParser(contentType)
        }
        scope.addContentTypeParser(contentType, { parseAs: 'string' }, (request, body, done) => {
            const text = typeof body === 'string' ? body : body.toString('utf8')
            rawBodies.set(request, text)
            const { data, error } = parseBody({ contentType, text })
            done(error, data)
        })
    }
    for (const route of routes) {
        scope.route({
            method: route.method,
            url: route.path,
            config: {
                security: security({ pluginId, route }),
                ...(isNil(route.rateLimit) ? {} : { rateLimit: { max: route.rateLimit.max, timeWindow: route.rateLimit.timeWindowMs, hook: 'preHandler' } }),
            },
            handler: async (request, reply) => handle({ route, request, reply }),
        })
    }
}

function parseBody({ contentType, text }: { contentType: string, text: string }): { data: unknown, error: Error | null } {
    if (text.length === 0) {
        return { data: null, error: null }
    }
    if (contentType.includes('x-www-form-urlencoded')) {
        return { data: Object.fromEntries(new URLSearchParams(text)), error: null }
    }
    if (!contentType.includes('json')) {
        return { data: text, error: null }
    }
    try {
        return { data: JSON.parse(text), error: null }
    }
    catch (error) {
        return { data: undefined, error: error instanceof Error ? error : new Error(String(error)) }
    }
}

async function handle({ route, request, reply }: { route: PluginRoute, request: FastifyRequest, reply: FastifyReply }): Promise<FastifyReply> {
    try {
        const response = await route.handler(pluginHttp.toPluginRequest({ request }))
        return await send({ reply, response })
    }
    catch (error) {
        if (isPluginError(error)) {
            return reply.status(error.status).send({ code: error.code, params: { message: error.message, ...error.params } })
        }
        throw error
    }
}

async function send({ reply, response }: { reply: FastifyReply, response: PluginResponse }): Promise<FastifyReply> {
    for (const [name, value] of Object.entries(response.headers ?? {})) {
        void reply.header(name, value)
    }
    if (!isNil(response.redirect)) {
        return reply.redirect(response.redirect, response.status ?? 302)
    }
    return reply.status(response.status ?? 200).send(response.body ?? null)
}

function security({ pluginId, route }: { pluginId: string, route: PluginRoute }): FastifyRouteSecurity {
    const access: RouteAccess = route.access
    const principals = principalTypes({ kinds: route.principals ?? ['user'] })
    switch (access) {
        case 'public':
            return securityAccess.public()
        case 'engine':
            return securityAccess.engine()
        case 'platform-admin':
            return securityAccess.platformAdminOnly(principals)
        case 'platform-user':
            return securityAccess.publicPlatform(principals)
        default:
            return securityAccess.project(principals, permissionOf({ pluginId, value: access.project.permission }), projectResource({ pluginId, source: access.project.from }))
    }
}

function principalTypes({ kinds }: { kinds: PrincipalKind[] }): (PrincipalType.USER | PrincipalType.SERVICE | PrincipalType.ENGINE)[] {
    return kinds.map((kind) => {
        switch (kind) {
            case 'user':
                return PrincipalType.USER
            case 'api-key':
                return PrincipalType.SERVICE
            case 'engine':
                return PrincipalType.ENGINE
        }
    })
}

function permissionOf({ pluginId, value }: { pluginId: string, value: string | undefined }): Permission | undefined {
    if (isNil(value)) {
        return undefined
    }
    const permission = Object.values(Permission).find((candidate) => candidate === value)
    if (isNil(permission)) {
        throw new Error(`[pluginHost] Plugin ${pluginId} uses unknown permission ${value}`)
    }
    return permission
}

function projectResource({ pluginId, source }: { pluginId: string, source: ProjectIdSource }): ProjectResource {
    if ('query' in source) {
        return { type: ProjectResourceType.QUERY, queryKey: source.query }
    }
    if ('body' in source) {
        return { type: ProjectResourceType.BODY, bodyKey: source.body }
    }
    if ('table' in source) {
        return {
            type: ProjectResourceType.TABLE,
            tableName: entityFor({ pluginId, table: source.table }),
            entitySourceType: EntitySourceType.PARAM,
            lookup: { paramKey: source.param, entityField: source.field ?? 'id' },
        }
    }
    return { type: ProjectResourceType.PARAM, paramKey: source.param }
}

function entityFor({ pluginId, table }: { pluginId: string, table: string }): EntitySchema<unknown> {
    const entities = databaseConnection().options.entities ?? []
    const target = Object.values(entities).find((candidate) => candidate instanceof EntitySchema && (candidate.options.tableName ?? candidate.options.name) === table)
    if (!(target instanceof EntitySchema)) {
        throw new Error(`[pluginHost] Plugin ${pluginId} scopes a route by unknown table ${table}`)
    }
    return target
}

function toPluginPrincipal({ principal, projectId }: { principal: Principal | undefined | null, projectId: string | null }): PluginPrincipal | null {
    if (isNil(principal)) {
        return null
    }
    switch (principal.type) {
        case PrincipalType.USER:
            return { kind: 'user', id: principal.id, userId: principal.id, platformId: principal.platform.id, projectId }
        case PrincipalType.SERVICE:
            return { kind: 'api-key', id: principal.id, userId: null, platformId: principal.platform.id, projectId }
        case PrincipalType.ENGINE:
            return { kind: 'engine', id: principal.id, userId: null, platformId: principal.platform.id, projectId: projectId ?? principal.projectId }
        default:
            return null
    }
}

function stringRecord({ value }: { value: unknown }): Record<string, string> {
    if (typeof value !== 'object' || value === null) {
        return {}
    }
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => typeof entry === 'string' ? [[key, entry]] : []))
}

function queryRecord({ value }: { value: unknown }): Record<string, string | string[] | undefined> {
    if (typeof value !== 'object' || value === null) {
        return {}
    }
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]): [string, string | string[]][] => {
        if (typeof entry === 'string') {
            return [[key, entry]]
        }
        if (Array.isArray(entry)) {
            return [[key, entry.filter((item): item is string => typeof item === 'string')]]
        }
        return []
    }))
}

function headerRecord({ value }: { value: FastifyRequest['headers'] }): Record<string, string | undefined> {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, Array.isArray(entry) ? entry.join(', ') : entry]))
}
