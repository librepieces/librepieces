import { PlatformId } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { VerifiedDomainHooks } from '../../../../authentication/verified-domain-hooks'

export const authnSsoSamlService = (_log: FastifyBaseLogger): VerifiedDomainHooks => ({
    async findPlatformIdByDomain(): Promise<PlatformId | null> {
        return null
    },
})
