import { ActivepiecesError, ErrorCode, isNil } from '@activepieces/core-utils'
import { OAuth2AuthorizationMethod } from '@activepieces/pieces-framework'
import { AppConnectionType, OAuth2GrantType, PlatformOAuth2ConnectionValue } from '@activepieces/shared'
import { AxiosError, AxiosHeaders } from 'axios'
import { FastifyBaseLogger } from 'fastify'
import { setPlatformOAuthService } from '../../app-connection/app-connection-service/oauth2'
import { OAuth2Service } from '../../app-connection/app-connection-service/oauth2/oauth2-service'
import { oauth2Util } from '../../app-connection/app-connection-service/oauth2/oauth2-util'
import { OAuth2AuthorizationMethodName, OAuth2ExtensionPoint, PlatformOAuth2Provider, PlatformOAuth2TokenResult } from '../sdk/server'

const owners: string[] = []

export const pluginOAuth2 = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): OAuth2ExtensionPoint {
        return {
            providePlatformApps: (provider): void => {
                const owner = owners[0]
                if (!isNil(owner)) {
                    throw new Error(`[pluginHost] Platform OAuth2 apps are already provided by plugin ${owner}`)
                }
                owners.push(pluginId)
                setPlatformOAuthService(platformOAuth2Service({ provider, log }))
                log.info({ plugin: { id: pluginId } }, '[pluginHost] Plugin provides platform OAuth2 apps')
            },
        }
    },
}

function platformOAuth2Service({ provider, log }: { provider: PlatformOAuth2Provider, log: FastifyBaseLogger }): OAuth2Service<PlatformOAuth2ConnectionValue> {
    return {
        claim: async ({ platformId, pieceName, request }): Promise<PlatformOAuth2ConnectionValue> => {
            const authorizationMethod = request.authorizationMethod ?? OAuth2AuthorizationMethod.BODY
            const redirectUrl = request.redirectUrl ?? ''
            const result = await provider.requestToken({
                platformId,
                pieceName,
                clientId: request.clientId,
                tokenUrl: request.tokenUrl,
                authorizationMethod: methodName({ method: authorizationMethod }),
                resource: request.resource ?? null,
                grant: { type: 'authorization_code', code: request.code, redirectUrl, codeVerifier: request.codeVerifier ?? null },
            })
            if (!result.ok) {
                log.error({ piece: { name: pieceName }, platform: { id: platformId }, oauth2: { status: result.status, error: result.error } }, '[pluginHost] Platform OAuth2 claim failed')
                throw new ActivepiecesError({
                    code: ErrorCode.INVALID_CLAIM,
                    params: {
                        clientId: request.clientId,
                        tokenUrl: request.tokenUrl,
                        redirectUrl,
                        message: result.description ?? result.error,
                    },
                })
            }
            return {
                ...toTokenFields({ token: result.token, previous: null }),
                type: AppConnectionType.PLATFORM_OAUTH2,
                client_id: request.clientId,
                token_url: request.tokenUrl,
                redirect_url: redirectUrl,
                grant_type: OAuth2GrantType.AUTHORIZATION_CODE,
                authorization_method: authorizationMethod,
                props: request.props,
                resource: request.resource,
            }
        },
        refresh: async ({ platformId, pieceName, connectionValue }): Promise<PlatformOAuth2ConnectionValue> => {
            if (!oauth2Util(log).isExpired(connectionValue)) {
                return connectionValue
            }
            const result = await provider.requestToken({
                platformId,
                pieceName,
                clientId: connectionValue.client_id,
                tokenUrl: connectionValue.token_url,
                authorizationMethod: methodName({ method: connectionValue.authorization_method ?? OAuth2AuthorizationMethod.BODY }),
                resource: connectionValue.resource ?? null,
                grant: { type: 'refresh_token', refreshToken: connectionValue.refresh_token },
            })
            if (!result.ok) {
                throw toTokenEndpointError({ result })
            }
            return {
                ...connectionValue,
                ...toTokenFields({ token: result.token, previous: connectionValue }),
            }
        },
    }
}

function toTokenFields({ token, previous }: { token: Record<string, unknown>, previous: PlatformOAuth2ConnectionValue | null }): TokenFields {
    const { access_token, refresh_token, token_type, scope, expires_in, ...data } = token
    const expiresIn = Number(expires_in)
    return {
        access_token: typeof access_token === 'string' ? access_token : previous?.access_token ?? '',
        refresh_token: typeof refresh_token === 'string' && refresh_token !== '' ? refresh_token : previous?.refresh_token ?? '',
        token_type: typeof token_type === 'string' ? token_type : previous?.token_type ?? '',
        scope: typeof scope === 'string' ? scope : previous?.scope ?? '',
        expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : previous?.expires_in,
        claimed_at: Math.round(Date.now() / 1000),
        data,
    }
}

function toTokenEndpointError({ result }: { result: Extract<PlatformOAuth2TokenResult, { ok: false }> }): AxiosError {
    const body = { error: result.error, error_description: result.description }
    return new AxiosError(result.description ?? result.error, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
        data: body,
        status: result.status,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
    })
}

function methodName({ method }: { method: string }): OAuth2AuthorizationMethodName {
    return method === 'HEADER' ? 'HEADER' : 'BODY'
}

type TokenFields = Pick<PlatformOAuth2ConnectionValue, 'access_token' | 'refresh_token' | 'token_type' | 'scope' | 'expires_in' | 'claimed_at' | 'data'>
