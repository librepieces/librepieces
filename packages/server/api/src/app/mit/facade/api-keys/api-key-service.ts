import { system } from '../../../helper/system/system'
import { ApiKeyIdentity, identityPort } from '../../ports'
import { communityApiKeys, GeneratedApiKey } from '../../ports/defaults/community-api-keys'

export function generateApiKey(): GeneratedApiKey {
    return communityApiKeys.generateApiKey()
}

export const apiKeyService = {
    getByValue: (value: string): Promise<ApiKeyIdentity | null> =>
        identityPort.get(system.globalLogger()).resolveApiKey({ value }),
}
