import { OPEN_SOURCE_PLAN, PlatformPlan } from '@activepieces/shared'
import type { PlanPort } from '../plan.port'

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
    assertWithinLimit: async () => undefined,
})
