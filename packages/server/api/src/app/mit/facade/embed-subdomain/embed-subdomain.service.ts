import { isNil } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { domainHelper } from '../../../helper/domain-helper'
import { embedPort } from '../../ports'

export const embedSubdomainService = (log: FastifyBaseLogger) => ({
    async getByHostname({ hostname }: { hostname: string }): Promise<{ platformId: string } | null> {
        const platformId = await embedPort.get(log).resolvePlatformIdByHostname({ hostname })
        return isNil(platformId) ? null : { platformId }
    },
    async getPublicApiBaseUrl({ platformId }: { platformId: string }): Promise<string> {
        const custom = await embedPort.get(log).getPublicApiBaseUrl({ platformId })
        return custom ?? domainHelper.getPublicApiUrl({ path: '' })
    },
})
