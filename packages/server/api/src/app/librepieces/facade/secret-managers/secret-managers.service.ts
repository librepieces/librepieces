import { FastifyBaseLogger } from 'fastify'
import { system } from '../../../helper/system/system'
import { credentialsPort } from '../../ports'

export const secretManagersService = (log: FastifyBaseLogger) => ({
    resolveObject: <T>(params: { value: T, platformId: string, projectIds?: string[], throwOnFailure?: boolean }): Promise<T> =>
        credentialsPort.get(log).resolveObject(params),

    resolveString: (params: { key: string, platformId: string, projectIds?: string[], throwOnFailure: boolean }): Promise<string> =>
        credentialsPort.get(log).resolveString(params),
})

export function containsSecretManagerReference(value: unknown): boolean {
    return credentialsPort.get(system.globalLogger()).isReference(value)
}
