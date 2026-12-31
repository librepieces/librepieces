import { Permission } from '@activepieces/core-utils'
import { isNil, Principal, PrincipalType } from '@activepieces/shared'
import { errorCodes, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { EntitySchema } from 'typeorm'
import { EntitySourceType, ProjectResource, ProjectResourceType } from '../../core/security/authorization/common'
import { FastifyRouteSecurity, securityAccess } from '../../core/security/authorization/fastify-security'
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

    toPrincipal({ principal, projectId }: { principal: Principal, projectId: string | null }): PluginPrincipal | null {
        return toPluginPrincipal({ principal, projectId })
    },

    isSafeParam({ value }: { value: string }): boolean {
        return isSafeIdentifier({ value })
    },

    permissionOf({ pluginId, value }: { pluginId: string, value: string | undefined }): Permission | undefined {
        return permissionOf({ pluginId, value })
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
const MAX_PARAM_LENGTH = 256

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
            onRequest: async (request, reply) => rejectMissingCredentials({ route, request, reply }),
            preValidation: async (request, reply) => rejectMalformedInput({ route, request, reply }),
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
    catch {
        return { data: undefined, error: new errorCodes.FST_ERR_CTP_INVALID_JSON_BODY() }
    }
}

async function rejectMissingCredentials({ route, request, reply }: { route: PluginRoute, request: FastifyRequest, reply: FastifyReply }): Promise<FastifyReply | undefined> {
    const response = route.unauthenticated
    if (isNil(response) || route.access === 'public' || request.headers.authorization?.startsWith('Bearer ')) {
        return undefined
    }
    return send({ reply, response: { ...response, status: response.status ?? 401 } })
}

async function rejectMalformedInput({ route, request, reply }: { route: PluginRoute, request: FastifyRequest, reply: FastifyReply }): Promise<FastifyReply | undefined> {
    const message = malformedInput({ route, request })
    if (isNil(message)) {
        return undefined
    }
    return reply.status(400).send({ code: 'VALIDATION', params: { message } })
}

function malformedInput({ route, request }: { route: PluginRoute, request: FastifyRequest }): string | null {
    const params = typeof request.params === 'object' && request.params !== null ? Object.entries(request.params) : []
    for (const [key, value] of params) {
        if (typeof value !== 'string' || !isSafeIdentifier({ value })) {
            return `Invalid path parameter ${key}`
        }
    }
    const query = typeof request.query === 'object' && request.query !== null ? Object.entries(request.query) : []
    for (const [key, value] of query) {
        const values: unknown[] = Array.isArray(value) ? value : [value]
        if (values.some((item) => typeof item === 'string' && !isStorableText({ value: item }))) {
            return `Invalid query parameter ${key}`
        }
    }
    const projectId = projectIdInput({ route, request })
    if (projectId.present && (typeof projectId.value !== 'string' || !isSafeIdentifier({ value: projectId.value }))) {
        return 'Invalid project id'
    }
    return null
}

function projectIdInput({ route, request }: { route: PluginRoute, request: FastifyRequest }): { present: boolean, value: unknown } {
    const access = route.access
    if (typeof access === 'string') {
        return { present: false, value: undefined }
    }
    const source = access.project.from
    if ('query' in source) {
        return fieldOf({ container: request.query, key: source.query })
    }
    if ('body' in source) {
        return fieldOf({ container: request.body, key: source.body })
    }
    return { present: false, value: undefined }
}

function fieldOf({ container, key }: { container: unknown, key: string }): { present: boolean, value: unknown } {
    if (typeof container !== 'object' || container === null || !(key in container)) {
        return { present: false, value: undefined }
    }
    return { present: true, value: Object.entries(container).find(([name]) => name === key)?.[1] }
}

function isSafeIdentifier({ value }: { value: string }): boolean {
    return value.length <= MAX_PARAM_LENGTH && isStorableText({ value }) && Array.from(value).every((char) => {
        const code = char.codePointAt(0) ?? 0
        return code > 0x1F && code !== 0x7F && code !== 0xFFFD
    })
}

function isStorableText({ value }: { value: string }): boolean {
    return !value.includes(String.fromCharCode(0)) && Array.from(value).every((char) => {
        const code = char.codePointAt(0) ?? 0
        return code < 0xD800 || code > 0xDFFF
    })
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
