import { PlatformUsageMetric } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { projectService } from '../../../../project/project-service'
import { planPort } from '../../../ports'

export const projectLimitsService = (log: FastifyBaseLogger) => ({
    async checkActiveFlowsExceededLimit({ projectId }: { projectId: string }): Promise<void> {
        const platformId = await projectService(log).getPlatformId(projectId)
        await planPort.get(log).assertWithinLimit({ platformId, projectId, metric: PlatformUsageMetric.ACTIVE_FLOWS, additional: 1 })
    },
})
