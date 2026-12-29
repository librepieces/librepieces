import { FastifyBaseLogger } from 'fastify'
import { EmailDomainHooks } from '../../../../authentication/email-domain-hooks'

export const emailDomainService = (_log: FastifyBaseLogger): EmailDomainHooks => ({
    async listVerifiedDomains(): Promise<string[]> {
        return []
    },
})
