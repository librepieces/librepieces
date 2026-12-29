import { PlatformOAuth2ConnectionValue } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { OAuth2Service } from '../../../app-connection/app-connection-service/oauth2/oauth2-service'
import { unavailable } from '../unavailable'

export const platformOAuth2Service = (_log: FastifyBaseLogger): OAuth2Service<PlatformOAuth2ConnectionValue> =>
    unavailable<OAuth2Service<PlatformOAuth2ConnectionValue>>('platform-oauth2')
