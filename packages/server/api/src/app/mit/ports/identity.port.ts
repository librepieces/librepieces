import { communityApiKeys } from './defaults/community-api-keys'
import { definePort } from './port'

/**
 * Ways to authenticate other than the core's email/password:
 * API keys (service principals) and third-party sign-in (Google, GitHub, SAML…).
 *
 * Community default: keys stored in the api_key table are valid (as in upstream CE), no third-party provider.
 */
export type ApiKeyIdentity = {
    id: string
    platformId: string
}

export type IdentityPort = {
    /** Returns the key's identity, or null when the value is not a valid key. */
    resolveApiKey(params: { value: string }): Promise<ApiKeyIdentity | null>
    getThirdPartyRedirectUrl(): Promise<string | null>
}

export const identityPort = definePort<IdentityPort>('identity', () => ({
    resolveApiKey: communityApiKeys.resolveApiKey,
    getThirdPartyRedirectUrl: async () => null,
}))
