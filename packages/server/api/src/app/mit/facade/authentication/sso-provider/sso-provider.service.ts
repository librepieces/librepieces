import { FastifyBaseLogger } from 'fastify'
import { SsoProviderHooks } from '../../../../authentication/sso-provider-hooks'

export const ssoProviderService = (_log: FastifyBaseLogger): SsoProviderHooks => ({
    async followLiveSaml() {
        return []
    },
})
