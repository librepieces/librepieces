import { isNil } from '@activepieces/core-utils'
import { repoFactory } from '../../../core/db/repo-factory'
import { getConcurrencyPoolLimitKey, getProjectConcurrencyPoolKey } from '../../../database/redis/keys'
import { distributedStore } from '../../../database/redis-connections'
import { projectRepo } from '../../../project/project-repo'
import { ConcurrencyPoolEntity } from '../../facade/platform/concurrency-pool/concurrency-pool.entity'

const concurrencyPoolRepo = repoFactory(ConcurrencyPoolEntity)

async function getProjectPoolId({ projectId }: { projectId: string }): Promise<string | null> {
    const cached = await distributedStore.get<string>(getProjectConcurrencyPoolKey(projectId))
    if (!isNil(cached)) {
        return cached
    }
    const project = await projectRepo().findOneBy({ id: projectId })
    const poolId = project?.poolId ?? null
    if (!isNil(poolId)) {
        await distributedStore.put(getProjectConcurrencyPoolKey(projectId), poolId, CACHE_TTL_SECONDS)
    }
    return poolId
}

async function getPoolLimit({ poolId }: { poolId: string }): Promise<number | null> {
    const cached = await distributedStore.get<number>(getConcurrencyPoolLimitKey(poolId))
    if (!isNil(cached)) {
        return cached
    }
    const pool = await concurrencyPoolRepo().findOneBy({ id: poolId })
    if (isNil(pool)) {
        return null
    }
    await distributedStore.put(getConcurrencyPoolLimitKey(poolId), pool.maxConcurrentJobs, CACHE_TTL_SECONDS)
    return pool.maxConcurrentJobs
}

export const communityConcurrency = {
    getProjectPoolId,
    getPoolLimit,
}

const CACHE_TTL_SECONDS = 60
