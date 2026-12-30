import { PlatformUsageMetric } from '@activepieces/core-utils'
import { PlatformPlan, PlatformPlanLimits, PlatformUsage } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { EntityManager } from 'typeorm'
import { repoFactory } from '../../../../core/db/repo-factory'
import { planPort } from '../../../ports'
import { PlatformPlanEntity } from './platform-plan.entity'

// Table created by the MIT migrations; the core's worker-group service reads it directly.
export const platformPlanRepo = repoFactory(PlatformPlanEntity)

export const platformPlanService = (log: FastifyBaseLogger) => ({
    getOrCreateForPlatform: (platformId: string): Promise<PlatformPlan> => planPort.get(log).getPlan({ platformId }),

    onPlatformCreated: (platformId: string): Promise<PlatformPlan> => planPort.get(log).onPlatformCreated({ platformId }),

    async update({ platformId, ...changes }: { platformId: string } & Partial<PlatformPlanLimits>): Promise<void> {
        await planPort.get(log).updatePlan({ platformId, changes })
    },

    getUsage: (platformId: string): Promise<PlatformUsage> => planPort.get(log).getUsage({ platformId }),

    async checkActiveFlowsExceededLimit(platformId: string): Promise<void> {
        await planPort.get(log).assertWithinLimit({ platformId, metric: PlatformUsageMetric.ACTIVE_FLOWS, additional: 1 })
    },

    async checkUsersExceededLimit({ platformId, additionalSeatsNeeded }: CheckUsersParams): Promise<void> {
        await planPort.get(log).assertWithinLimit({ platformId, metric: PlatformUsageMetric.USERS, additional: additionalSeatsNeeded ?? 1 })
    },
})

type CheckUsersParams = {
    platformId: string
    entityManager?: EntityManager
    additionalSeatsNeeded?: number
}
