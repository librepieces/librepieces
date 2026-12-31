import { IncomingMessage } from 'node:http'
import { Duplex } from 'node:stream'
import { isNil, tryCatch, tryCatchSync } from '@activepieces/core-utils'
import { PrincipalType } from '@activepieces/shared'
import { FastifyBaseLogger, FastifyPluginAsync } from 'fastify'
import { RawData, WebSocket, WebSocketServer } from 'ws'
import { accessTokenManager } from '../../authentication/lib/access-token-manager'
import { AuthorizationRouteSecurity } from '../../core/security/authorization/authorization'
import { AuthorizationType, RouteKind } from '../../core/security/authorization/common'
import { authorizeOrThrow } from '../../core/security/v2/authz/authorize'
import { PluginPrincipal, PluginSocket, PluginSocketMessage, PluginSocketRoute, SocketPrincipalKind } from '../sdk/server'
import { pluginHttp } from './http'

export const pluginSockets = {
    mount({ pluginId, route }: { pluginId: string, route: PluginSocketRoute }): MountedSocketRoute {
        const segments = `${PREFIX}/${pluginId}${route.path}`.split('/').filter((segment) => segment.length > 0)
        return { pluginId, route, segments }
    },

    validate({ pluginId, route }: { pluginId: string, route: PluginSocketRoute }): void {
        if (!route.path.startsWith('/')) {
            throw new Error(`[pluginHost] Plugin ${pluginId} websocket path ${route.path} must start with /`)
        }
        if (typeof route.access !== 'string') {
            pluginHttp.permissionOf({ pluginId, value: route.access.project.permission })
        }
    },

    module({ routes, log }: { routes: MountedSocketRoute[], log: FastifyBaseLogger }): FastifyPluginAsync {
        return async (app) => {
            const servers = new Map(routes.map((mounted) => [mounted, new WebSocketServer({ noServer: true, maxPayload: maxPayloadOf({ route: mounted.route }) })]))
            const clients = new Set<TrackedClient>()
            app.server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
                const match = matchRoute({ routes, url: request.url ?? '' })
                if (isNil(match)) {
                    return
                }
                const server = servers.get(match.mounted)
                if (isNil(server)) {
                    return
                }
                server.handleUpgrade(request, socket, head, (ws) => {
                    const tracked: TrackedClient = { ws, alive: true }
                    clients.add(tracked)
                    ws.on('pong', () => {
                        tracked.alive = true
                    })
                    ws.on('close', () => clients.delete(tracked))
                    accept({ ws, request, match, log })
                })
            })
            const heartbeat = setInterval(() => {
                for (const client of clients) {
                    if (!client.alive) {
                        client.ws.terminate()
                        continue
                    }
                    client.alive = false
                    client.ws.ping()
                }
            }, HEARTBEAT_MS)
            heartbeat.unref()
            app.addHook('onClose', async () => {
                clearInterval(heartbeat)
                for (const client of clients) {
                    client.ws.close(1001, 'Server shutting down')
                }
                for (const server of servers.values()) {
                    server.close()
                }
            })
        }
    },
}

function accept({ ws, request, match, log }: { ws: WebSocket, request: IncomingMessage, match: RouteMatch, log: FastifyBaseLogger }): void {
    const { mounted, params, query } = match
    const child = log.child({ plugin: { id: mounted.pluginId }, websocket: mounted.route.path })
    const pending: PluginSocketMessage[] = []
    const messageHandlers: ((message: PluginSocketMessage) => void)[] = []
    const state: { phase: 'auth' | 'authorizing' | 'open' } = { phase: 'auth' }
    const authTimer = setTimeout(() => ws.close(CLOSE_UNAUTHENTICATED, 'Authentication timeout'), AUTH_TIMEOUT_MS)
    ws.on('close', () => clearTimeout(authTimer))
    ws.on('message', (data: RawData, isBinary: boolean) => {
        const message = toMessage({ data, isBinary })
        if (state.phase === 'auth') {
            state.phase = 'authorizing'
            authorize({ message, mounted, params, query, log: child })
                .then((principal) => {
                    clearTimeout(authTimer)
                    if (ws.readyState !== WebSocket.OPEN) {
                        return
                    }
                    state.phase = 'open'
                    ws.send(JSON.stringify({ type: 'ready' }))
                    const socket = pluginSocket({ ws, pending, messageHandlers })
                    const pluginRequest = { params, query, headers: headerRecord({ request }), ip: request.socket.remoteAddress ?? '', principal }
                    return runHandler({ route: mounted.route, socket, request: pluginRequest, ws, log: child })
                })
                .catch((error: unknown) => {
                    const failure = closeFor({ error })
                    child.info({ code: failure.code, error: failure.reason }, '[pluginHost] Websocket refused')
                    ws.close(failure.code, failure.reason)
                })
            return
        }
        if (messageHandlers.length === 0) {
            pending.push(message)
            return
        }
        for (const handler of messageHandlers) {
            handler(message)
        }
    })
}

async function runHandler({ route, socket, request, ws, log }: { route: PluginSocketRoute, socket: PluginSocket, request: Parameters<PluginSocketRoute['handler']>[0]['request'], ws: WebSocket, log: FastifyBaseLogger }): Promise<void> {
    const { error } = await tryCatch(async () => route.handler({ socket, request }))
    if (!isNil(error)) {
        log.error({ error }, '[pluginHost] Websocket handler failed')
        ws.close(1011, 'Plugin error')
    }
}

async function authorize({ message, mounted, params, query, log }: { message: PluginSocketMessage, mounted: MountedSocketRoute, params: Record<string, string>, query: Record<string, string>, log: FastifyBaseLogger }): Promise<PluginPrincipal> {
    const token = tokenOf({ message })
    if (isNil(token)) {
        throw new SocketRefusal({ code: CLOSE_UNAUTHENTICATED, reason: 'Expected an auth message' })
    }
    const verified = await tryCatch(async () => accessTokenManager(log).verifyPrincipal(token))
    const principal = verified.data
    if (!isNil(verified.error) || isNil(principal)) {
        throw new SocketRefusal({ code: CLOSE_UNAUTHENTICATED, reason: 'Invalid token' })
    }
    const projectId = projectIdOf({ route: mounted.route, params, query })
    const security = securityOf({ pluginId: mounted.pluginId, route: mounted.route, projectId })
    const authorized = await tryCatch(async () => authorizeOrThrow(principal, security, log))
    if (!isNil(authorized.error)) {
        throw new SocketRefusal({ code: CLOSE_FORBIDDEN, reason: 'Access denied' })
    }
    const pluginPrincipal = pluginHttp.toPrincipal({ principal, projectId })
    if (isNil(pluginPrincipal) || pluginPrincipal.kind === 'engine') {
        throw new SocketRefusal({ code: CLOSE_FORBIDDEN, reason: 'Access denied' })
    }
    return pluginPrincipal
}

function tokenOf({ message }: { message: PluginSocketMessage }): string | null {
    if (message.kind !== 'text') {
        return null
    }
    const parsed = tryCatchSync((): unknown => JSON.parse(message.text))
    const value = parsed.data
    if (typeof value !== 'object' || value === null || !('type' in value) || value.type !== 'auth' || !('token' in value) || typeof value.token !== 'string') {
        return null
    }
    return value.token
}

function projectIdOf({ route, params, query }: { route: PluginSocketRoute, params: Record<string, string>, query: Record<string, string> }): string | null {
    const access = route.access
    if (typeof access === 'string') {
        return null
    }
    const source = access.project.from
    const value = 'param' in source ? params[source.param] : query[source.query]
    if (isNil(value) || !pluginHttp.isSafeParam({ value })) {
        throw new SocketRefusal({ code: CLOSE_FORBIDDEN, reason: 'Missing project id' })
    }
    return value
}

function securityOf({ pluginId, route, projectId }: { pluginId: string, route: PluginSocketRoute, projectId: string | null }): AuthorizationRouteSecurity {
    const allowedPrincipals = principalTypes({ kinds: route.principals ?? ['user'] })
    const access = route.access
    if (access === 'platform-admin' || access === 'platform-user') {
        return {
            kind: RouteKind.AUTHENTICATED,
            authorization: { type: AuthorizationType.PLATFORM, allowedPrincipals, adminOnly: access === 'platform-admin' },
        }
    }
    return {
        kind: RouteKind.AUTHENTICATED,
        authorization: {
            type: AuthorizationType.PROJECT,
            allowedPrincipals,
            permission: pluginHttp.permissionOf({ pluginId, value: access.project.permission }),
            projectId: projectId ?? undefined,
        },
    }
}

function principalTypes({ kinds }: { kinds: SocketPrincipalKind[] }): (PrincipalType.USER | PrincipalType.SERVICE)[] {
    return kinds.map((kind) => kind === 'user' ? PrincipalType.USER : PrincipalType.SERVICE)
}

function pluginSocket({ ws, pending, messageHandlers }: { ws: WebSocket, pending: PluginSocketMessage[], messageHandlers: ((message: PluginSocketMessage) => void)[] }): PluginSocket {
    return {
        send: async (data) => new Promise<void>((resolve, reject) => {
            if (ws.readyState !== WebSocket.OPEN) {
                resolve()
                return
            }
            ws.send(data, { binary: typeof data !== 'string' }, (error) => isNil(error) ? resolve() : reject(error))
        }),
        close: (params) => ws.close(params?.code ?? 1000, params?.reason),
        onMessage: (handler): void => {
            messageHandlers.push(handler)
            const queued = pending.splice(0, pending.length)
            for (const message of queued) {
                handler(message)
            }
        },
        onClose: (handler): void => {
            ws.on('close', (code: number, reason: Buffer) => handler({ code, reason: reason.toString('utf8') }))
        },
        pause: () => ws.pause(),
        resume: () => ws.resume(),
        bufferedAmount: () => ws.bufferedAmount,
        isOpen: () => ws.readyState === WebSocket.OPEN,
    }
}

function toMessage({ data, isBinary }: { data: RawData, isBinary: boolean }): PluginSocketMessage {
    const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data)
    if (isBinary) {
        return { kind: 'binary', data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength) }
    }
    return { kind: 'text', text: buffer.toString('utf8') }
}

function matchRoute({ routes, url }: { routes: MountedSocketRoute[], url: string }): RouteMatch | null {
    const parsed = tryCatchSync(() => new URL(url, 'http://localhost'))
    if (isNil(parsed.data) || !parsed.data.pathname.startsWith(PREFIX)) {
        return null
    }
    const pathSegments = parsed.data.pathname.split('/').filter((segment) => segment.length > 0)
    const query = Object.fromEntries(Array.from(parsed.data.searchParams.entries()).filter(([key, value]) => key !== 'token' && pluginHttp.isSafeParam({ value })))
    for (const mounted of routes) {
        const params = matchSegments({ pattern: mounted.segments, actual: pathSegments })
        if (!isNil(params)) {
            return { mounted, params, query }
        }
    }
    return null
}

function matchSegments({ pattern, actual }: { pattern: string[], actual: string[] }): Record<string, string> | null {
    if (pattern.length !== actual.length) {
        return null
    }
    const entries: [string, string][] = []
    for (const [index, expected] of pattern.entries()) {
        const decoded = tryCatchSync(() => decodeURIComponent(actual[index]))
        if (isNil(decoded.data)) {
            return null
        }
        if (expected.startsWith(':')) {
            if (!pluginHttp.isSafeParam({ value: decoded.data })) {
                return null
            }
            entries.push([expected.slice(1), decoded.data])
            continue
        }
        if (expected !== decoded.data) {
            return null
        }
    }
    return Object.fromEntries(entries)
}

function maxPayloadOf({ route }: { route: PluginSocketRoute }): number {
    return Math.min(Math.max(route.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES, 1024), MAX_MESSAGE_BYTES)
}

function headerRecord({ request }: { request: IncomingMessage }): Record<string, string | undefined> {
    return Object.fromEntries(Object.entries(request.headers).map(([key, entry]) => [key, Array.isArray(entry) ? entry.join(', ') : entry]))
}

function closeFor({ error }: { error: unknown }): { code: number, reason: string } {
    if (error instanceof SocketRefusal) {
        return { code: error.code, reason: error.message }
    }
    return { code: 1011, reason: 'Could not open the connection' }
}

class SocketRefusal extends Error {
    readonly code: number
    constructor({ code, reason }: { code: number, reason: string }) {
        super(reason)
        this.code = code
    }
}

const PREFIX = '/api/v1/plugins'
const AUTH_TIMEOUT_MS = 10_000
const HEARTBEAT_MS = 30_000
const DEFAULT_MAX_MESSAGE_BYTES = 1024 * 1024
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024
const CLOSE_UNAUTHENTICATED = 4401
const CLOSE_FORBIDDEN = 4403

export type MountedSocketRoute = {
    pluginId: string
    route: PluginSocketRoute
    segments: string[]
}

type RouteMatch = {
    mounted: MountedSocketRoute
    params: Record<string, string>
    query: Record<string, string>
}

type TrackedClient = {
    ws: WebSocket
    alive: boolean
}
