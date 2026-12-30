import { isNil } from '@activepieces/core-utils'
import { ApEdition, ApplicationEventName, SAMLAuthnProviderConfig, UserIdentityProvider } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { EntityManager } from 'typeorm'
import { authenticationSideEffects } from '../../authentication/authentication-side-effects'
import { authenticationService } from '../../authentication/authentication.service'
import { emailDomainHooks } from '../../authentication/email-domain-hooks'
import { ssoProviderHooks } from '../../authentication/sso-provider-hooks'
import { verifiedDomainHooks } from '../../authentication/verified-domain-hooks'
import { system } from '../../helper/system/system'
import { AuthenticationAuditEventParams } from '../../platform/authentication-audit-events'
import { platformService } from '../../platform/platform.service'
import { communityApiKeys } from '../ports/defaults/community-api-keys'
import { identityPort } from '../ports/identity.port'
import { AuthExtensionPoint, ExternalSignIn, LiveSamlConfig, LiveSamlOutcome, Row, SqlExecutor } from '../sdk/server'

export const pluginAuth = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): AuthExtensionPoint {
        return {
            completeExternalSignIn: async (params) => completeExternalSignIn({ params, log }),
            platformIdForRequest: async ({ request }) => {
                if (!isNil(request.principal)) {
                    return request.principal.platformId
                }
                if (system.getEdition() === ApEdition.CLOUD) {
                    return null
                }
                const oldest = await platformService(log).getOldestPlatform()
                return oldest?.id ?? null
            },
            provideDomainDirectory: (directory) => {
                verifiedDomainHooks.set(() => ({
                    findPlatformIdByDomain: async ({ domain }) => directory.platformForDomain({ domain: domain.toLowerCase() }),
                }))
                emailDomainHooks.set(() => ({
                    listVerifiedDomains: async ({ platformId }) => directory.verifiedDomains({ platformId }),
                }))
                log.info({ plugin: { id: pluginId } }, '[pluginHost] Plugin provides the verified email domains')
            },
            onLiveSamlChanged: (handler) => {
                ssoProviderHooks.set(() => ({
                    followLiveSaml: async ({ entityManager, platformId, saml }) => {
                        const outcome = await handler({ platformId, saml: toLiveSaml({ saml }), tx: sqlExecutor({ entityManager }) })
                        return SAML_OUTCOME_EVENTS[outcome]
                    },
                }))
            },
            provideThirdPartyRedirectUrl: (resolver) => {
                identityPort.provide(() => ({
                    resolveApiKey: communityApiKeys.resolveApiKey,
                    getThirdPartyRedirectUrl: resolver,
                }), `plugin:${pluginId}`)
            },
        }
    },
}

async function completeExternalSignIn({ params, log }: { params: ExternalSignIn, log: FastifyBaseLogger }): Promise<{ response: Record<string, unknown>, signedUp: boolean }> {
    const provider = PROVIDERS[params.provider]
    const { response, signedUp } = await authenticationService(log).federatedAuthn({
        email: params.email,
        firstName: params.firstName,
        lastName: params.lastName,
        newsLetter: false,
        trackEvents: true,
        provider,
        predefinedPlatformId: params.platformId,
        imageUrl: params.imageUrl ?? undefined,
    })
    authenticationSideEffects(log).onSignIn({ response, signedUp, method: provider, ip: params.ip })
    return { response: { ...response }, signedUp }
}

function toLiveSaml({ saml }: { saml: SAMLAuthnProviderConfig | null }): LiveSamlConfig | null {
    if (isNil(saml)) {
        return null
    }
    return {
        idpMetadata: saml.idpMetadata,
        idpCertificate: saml.idpCertificate,
        ...(isNil(saml.attributeMapping) ? {} : { attributeMapping: saml.attributeMapping }),
    }
}

function sqlExecutor({ entityManager }: { entityManager: EntityManager }): SqlExecutor {
    return {
        query: async ({ sql, params }) => {
            const result: unknown = await entityManager.query(sql, params ?? [])
            return Array.isArray(result) ? result.filter(isRow) : []
        },
    }
}

function isRow(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const PROVIDERS: Record<ExternalSignIn['provider'], UserIdentityProvider> = {
    GOOGLE: UserIdentityProvider.GOOGLE,
    SAML: UserIdentityProvider.SAML,
}

const SAML_OUTCOME_EVENTS: Record<LiveSamlOutcome, AuthenticationAuditEventParams[]> = {
    connected: [{ action: ApplicationEventName.SAML_CONNECTED, data: {} }],
    enabled: [{ action: ApplicationEventName.SAML_ENABLED, data: {} }],
    replaced: [{ action: ApplicationEventName.SAML_CONNECTION_REPLACED, data: {} }],
    disabled: [{ action: ApplicationEventName.SSO_DISABLED, data: {} }],
    unchanged: [],
}
