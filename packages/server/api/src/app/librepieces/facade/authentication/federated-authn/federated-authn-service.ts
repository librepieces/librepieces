import { FastifyBaseLogger } from 'fastify'
import { identityPort } from '../../../ports'

export const federatedAuthnService = (log: FastifyBaseLogger) => ({
    getThirdPartyRedirectUrl: (): Promise<string | null> => identityPort.get(log).getThirdPartyRedirectUrl(),
})
