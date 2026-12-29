import { ActivepiecesError, ErrorCode, isNil, PlatformUsageMetric } from '@activepieces/core-utils'
import { FlowStatus, OPEN_SOURCE_PLAN, PlatformPlan } from '@activepieces/shared'
import { repoFactory } from '../../../core/db/repo-factory'
import { flowRepo } from '../../../flows/flow/flow.repo'
import { ProjectPlanEntity } from '../../facade/projects/project-plan/project-plan.entity'
import type { PlanPort } from '../plan.port'

const projectPlanRepo = repoFactory(ProjectPlanEntity)

const EPOCH = new Date(0).toISOString()

function openSourcePlanFor(platformId: string): PlatformPlan {
    return {
        ...OPEN_SOURCE_PLAN,
        id: `open-source-${platformId}`,
        created: EPOCH,
        updated: EPOCH,
        platformId,
        plan: null,
        usersLimit: null,
        scheduledUsersLimit: null,
        projectsLimit: null,
        activeFlowsLimit: null,
        licenseKey: null,
        licenseExpiresAt: null,
        workerGroupId: null,
    }
}

async function assertProjectActiveFlowsWithinLimit({ projectId, additional }: { projectId: string, additional: number }): Promise<void> {
    const projectPlan = await projectPlanRepo().findOneBy({ projectId })
    const limit = projectPlan?.activeFlowsLimit ?? null
    if (isNil(limit)) {
        return
    }
    const usage = await flowRepo().countBy({ projectId, status: FlowStatus.ENABLED })
    if (usage + additional > limit) {
        throw new ActivepiecesError({
            code: ErrorCode.QUOTA_EXCEEDED,
            params: { metric: PlatformUsageMetric.ACTIVE_FLOWS, usage, limit },
        })
    }
}

/**
 * Community behaviour: every platform has OPEN_SOURCE_PLAN, computed and not
 * stored; usage is not tracked and no limit applies.
 */
export const communityPlan = (): PlanPort => ({
    getPlan: async ({ platformId }) => openSourcePlanFor(platformId),
    onPlatformCreated: async ({ platformId }) => openSourcePlanFor(platformId),
    updatePlan: async () => undefined,
    getUsage: async () => ({
        creditsUsed: 0,
        creditsRemaining: null,
        creditsNextResetAt: null,
        appSumoAiCreditsUsed: null,
        appSumoAiCreditsRemaining: null,
        activeFlows: 0,
        teamProjects: 0,
        users: 0,
        activeUsers: 0,
        invitedSeats: 0,
    }),
    assertWithinLimit: async ({ projectId, metric, additional }) => {
        if (metric === PlatformUsageMetric.ACTIVE_FLOWS && !isNil(projectId)) {
            await assertProjectActiveFlowsWithinLimit({ projectId, additional: additional ?? 1 })
        }
    },
})
