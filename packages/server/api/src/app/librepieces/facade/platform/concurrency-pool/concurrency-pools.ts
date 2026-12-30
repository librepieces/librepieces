import { ActivepiecesError, apId, ErrorCode, isNil, tryCatch } from '@activepieces/core-utils'
import { repoFactory } from '../../../../core/db/repo-factory'
import { getConcurrencyPoolLimitKey, getProjectConcurrencyPoolKey } from '../../../../database/redis/keys'
import { distributedStore } from '../../../../database/redis-connections'
import { projectRepo } from '../../../../project/project-repo'
import { ConcurrencyPoolEntity } from './concurrency-pool.entity'

const concurrencyPoolRepo = repoFactory(ConcurrencyPoolEntity)

export const concurrencyPools = {
    async assignProjectToPool({ platformId, projectId, key, limit }: AssignProjectToPoolParams): Promise<string> {
        const project = await projectRepo().findOneBy({ id: projectId, platformId })
        if (isNil(project)) {
            throw new ActivepiecesError({
                code: ErrorCode.ENTITY_NOT_FOUND,
                params: { entityType: 'project', entityId: projectId },
            })
        }
        const poolId = await upsertPool({ platformId, key, limit })
        const previousPoolId = project.poolId ?? null
        if (previousPoolId !== poolId) {
            await projectRepo().update({ id: projectId, platformId }, { poolId })
        }
        await forgetCache({ projectId, poolIds: [poolId, previousPoolId] })
        if (!isNil(previousPoolId) && previousPoolId !== poolId) {
            await deleteProjectPoolIfUnused({ poolId: previousPoolId, projectId })
        }
        return poolId
    },

    async clearProjectPool({ projectId }: { projectId: string }): Promise<void> {
        const project = await projectRepo().findOneBy({ id: projectId })
        const previousPoolId = project?.poolId ?? null
        if (!isNil(previousPoolId)) {
            await projectRepo().update({ id: projectId }, { poolId: null })
        }
        await forgetCache({ projectId, poolIds: [previousPoolId] })
        if (!isNil(previousPoolId)) {
            await deleteProjectPoolIfUnused({ poolId: previousPoolId, projectId })
        }
    },

    async applyProjectLimit({ platformId, projectId, maxConcurrentJobs }: ApplyProjectLimitParams): Promise<void> {
        if (maxConcurrentJobs === undefined) {
            return
        }
        if (maxConcurrentJobs === null) {
            await concurrencyPools.clearProjectPool({ projectId })
            return
        }
        await concurrencyPools.assignProjectToPool({ platformId, projectId, key: projectPoolKey({ projectId }), limit: maxConcurrentJobs })
    },

    async deleteProjectPool({ platformId, projectId }: { platformId: string, projectId: string }): Promise<void> {
        const pool = await concurrencyPoolRepo().findOneBy({ platformId, key: projectPoolKey({ projectId }) })
        if (!isNil(pool)) {
            await concurrencyPoolRepo().delete({ id: pool.id, platformId })
        }
        await forgetCache({ projectId, poolIds: [pool?.id ?? null] })
    },
}

async function upsertPool({ platformId, key, limit }: { platformId: string, key: string, limit: number }): Promise<string> {
    const existing = await concurrencyPoolRepo().findOneBy({ platformId, key })
    if (!isNil(existing)) {
        await concurrencyPoolRepo().update({ id: existing.id, platformId }, { maxConcurrentJobs: limit })
        return existing.id
    }
    const id = apId()
    const { error } = await tryCatch(() => concurrencyPoolRepo().insert({ id, platformId, key, maxConcurrentJobs: limit }))
    if (isNil(error)) {
        return id
    }
    const raced = await concurrencyPoolRepo().findOneBy({ platformId, key })
    if (isNil(raced)) {
        throw error
    }
    await concurrencyPoolRepo().update({ id: raced.id, platformId }, { maxConcurrentJobs: limit })
    return raced.id
}

async function deleteProjectPoolIfUnused({ poolId, projectId }: { poolId: string, projectId: string }): Promise<void> {
    const pool = await concurrencyPoolRepo().findOneBy({ id: poolId })
    if (isNil(pool) || pool.key !== projectPoolKey({ projectId })) {
        return
    }
    const users = await projectRepo().createQueryBuilder('project').withDeleted().where({ poolId }).getCount()
    if (users === 0) {
        await concurrencyPoolRepo().delete({ id: poolId, platformId: pool.platformId })
    }
}

async function forgetCache({ projectId, poolIds }: { projectId: string, poolIds: (string | null)[] }): Promise<void> {
    const poolKeys = poolIds.filter((poolId): poolId is string => !isNil(poolId)).map((poolId) => getConcurrencyPoolLimitKey(poolId))
    await distributedStore.delete([getProjectConcurrencyPoolKey(projectId), ...poolKeys])
}

function projectPoolKey({ projectId }: { projectId: string }): string {
    return `${PROJECT_POOL_KEY_PREFIX}${projectId}`
}

const PROJECT_POOL_KEY_PREFIX = 'project:'

type AssignProjectToPoolParams = {
    platformId: string
    projectId: string
    key: string
    limit: number
}

type ApplyProjectLimitParams = {
    platformId: string
    projectId: string
    maxConcurrentJobs: number | null | undefined
}
