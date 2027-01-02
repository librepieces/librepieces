import { ActivepiecesError, ErrorCode, tryCatch } from '@activepieces/core-utils'
import { SecretManagerFieldsSeparator } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { CredentialsPort, credentialsPort } from '../ports/credentials.port'
import { CredentialsExtensionPoint, isPluginError, SecretReference, SecretResolver } from '../sdk/server'

export const pluginCredentials = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): CredentialsExtensionPoint {
        return {
            provide: (resolver) => {
                credentialsPort.provide((portLog) => hostCredentials({ resolver, log: portLog }), pluginId)
                log.info({ plugin: { id: pluginId } }, '[pluginHost] Plugin provides secret manager resolution')
            },
            resolve: ({ value, platformId, projectIds }) => credentialsPort.get(log).resolveObject({ value, platformId, projectIds, throwOnFailure: true }),
        }
    },
}

function hostCredentials({ resolver, log }: { resolver: SecretResolver, log: FastifyBaseLogger }): CredentialsPort {
    const resolveString: CredentialsPort['resolveString'] = async ({ key, platformId, projectIds, throwOnFailure }) => {
        const reference = parseReference({ value: key })
        if (reference === null) {
            return key
        }
        const { data, error } = await tryCatch(() => resolver.resolve({ reference, platformId, projectIds: projectIds ?? null }))
        if (error === null) {
            return data
        }
        const apError = toApError({ error, reference })
        if (throwOnFailure) {
            throw apError
        }
        log.warn({ secretManager: { connectionId: reference.connectionId, code: apError.error.code }, platform: { id: platformId } }, '[pluginHost] Secret manager reference not resolved, value left as is')
        return key
    }
    return {
        isReference: (value) => containsReference({ value }),
        resolveString,
        resolveObject: async ({ value, platformId, projectIds, throwOnFailure }) => {
            if (!containsReference({ value })) {
                return value
            }
            const copy = structuredClone(value)
            await resolveInPlace({
                node: copy,
                resolve: (key) => resolveString({ key, platformId, projectIds, throwOnFailure: throwOnFailure ?? true }),
            })
            return copy
        },
    }
}

async function resolveInPlace({ node, resolve }: { node: unknown, resolve: (key: string) => Promise<string> }): Promise<void> {
    if (typeof node !== 'object' || node === null) {
        return
    }
    for (const [key, child] of Object.entries(node)) {
        if (typeof child === 'string') {
            if (parseReference({ value: child }) !== null) {
                Reflect.set(node, key, await resolve(child))
            }
            continue
        }
        await resolveInPlace({ node: child, resolve })
    }
}

function containsReference({ value }: { value: unknown }): boolean {
    if (typeof value === 'string') {
        return parseReference({ value }) !== null
    }
    if (typeof value !== 'object' || value === null) {
        return false
    }
    return Object.values(value).some((child) => containsReference({ value: child }))
}

function parseReference({ value }: { value: unknown }): SecretReference | null {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    if (!trimmed.startsWith(REFERENCE_OPEN) || !trimmed.endsWith(REFERENCE_CLOSE)) {
        return null
    }
    const inner = trimmed.slice(REFERENCE_OPEN.length, trimmed.length - REFERENCE_CLOSE.length)
    if (!inner.includes(SecretManagerFieldsSeparator)) {
        return null
    }
    const [connectionId, ...params] = inner.split(SecretManagerFieldsSeparator)
    if (connectionId === undefined || !CONNECTION_ID_PATTERN.test(connectionId)) {
        return null
    }
    return { connectionId, params }
}

function toApError({ error, reference }: { error: unknown, reference: SecretReference }): ActivepiecesError {
    if (error instanceof ActivepiecesError) {
        return error
    }
    const message = error instanceof Error ? error.message : String(error)
    const provider = isPluginError(error) && typeof error.params.provider === 'string' ? error.params.provider : 'unknown'
    if (isPluginError(error) && error.code === ErrorCode.SECRET_MANAGER_CONNECTION_FAILED) {
        return new ActivepiecesError({ code: ErrorCode.SECRET_MANAGER_CONNECTION_FAILED, params: { message, provider } }, message)
    }
    return new ActivepiecesError({
        code: ErrorCode.SECRET_MANAGER_GET_SECRET_FAILED,
        params: { message, provider, request: { connectionId: reference.connectionId, params: reference.params } },
    }, message)
}

const REFERENCE_OPEN = '{{'
const REFERENCE_CLOSE = '}}'
const CONNECTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
