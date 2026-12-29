import { createHash, randomBytes } from 'node:crypto'
import { isNil } from '@activepieces/core-utils'
import { repoFactory } from '../../../core/db/repo-factory'
import { ApiKeyEntity } from '../../facade/api-keys/api-key-entity'
import type { ApiKeyIdentity } from '../identity.port'

const apiKeyRepo = repoFactory(ApiKeyEntity)

function hashApiKey(value: string): string {
    return createHash('sha256').update(value).digest('hex')
}

function generateApiKey(): GeneratedApiKey {
    const secret = `${API_KEY_PREFIX}${randomBytes(API_KEY_BYTES).toString('hex')}`
    return {
        secret,
        secretHashed: hashApiKey(secret),
        secretTruncated: secret.slice(-TRUNCATED_LENGTH),
    }
}

async function resolveApiKey({ value }: { value: string }): Promise<ApiKeyIdentity | null> {
    const apiKey = await apiKeyRepo().findOneBy({ hashedValue: hashApiKey(value) })
    if (isNil(apiKey)) {
        return null
    }
    return { id: apiKey.id, platformId: apiKey.platformId }
}

export const communityApiKeys = {
    generateApiKey,
    resolveApiKey,
}

const API_KEY_PREFIX = 'sk-'
const API_KEY_BYTES = 32
const TRUNCATED_LENGTH = 4

export type GeneratedApiKey = {
    secret: string
    secretHashed: string
    secretTruncated: string
}
