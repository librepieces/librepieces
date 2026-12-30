import { createHash, randomBytes } from 'node:crypto'
import { isNil, tryCatch } from '@activepieces/core-utils'
import { repoFactory } from '../../../core/db/repo-factory'
import { system } from '../../../helper/system/system'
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
    await touchLastUsedAt({ id: apiKey.id, lastUsedAt: apiKey.lastUsedAt })
    return { id: apiKey.id, platformId: apiKey.platformId }
}

async function touchLastUsedAt({ id, lastUsedAt }: { id: string, lastUsedAt: string | null }): Promise<void> {
    const now = Date.now()
    const previous = isNil(lastUsedAt) ? Number.NaN : Date.parse(lastUsedAt)
    if (!Number.isNaN(previous) && now - previous < LAST_USED_AT_PRECISION_MS) {
        return
    }
    const { error } = await tryCatch(() => apiKeyRepo().query('UPDATE "api_key" SET "lastUsedAt" = $1 WHERE "id" = $2', [new Date(now).toISOString(), id]))
    if (!isNil(error)) {
        system.globalLogger().warn({ apiKey: { id }, error }, '[communityApiKeys] Could not record when the API key was last used')
    }
}

export const communityApiKeys = {
    generateApiKey,
    hashApiKey,
    resolveApiKey,
}

const API_KEY_PREFIX = 'sk-'
const API_KEY_BYTES = 32
const TRUNCATED_LENGTH = 4
const LAST_USED_AT_PRECISION_MS = 60_000

export type GeneratedApiKey = {
    secret: string
    secretHashed: string
    secretTruncated: string
}
