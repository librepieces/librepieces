import { PlatformUsageMetric } from '@activepieces/core-utils'
import { PlatformPlan, PlatformPlanLimits, PlatformUsage } from '@activepieces/shared'
import { communityPlan } from './defaults/community-plan'
import { definePort } from './port'

/**
 * The platform's plan: which features are on and which limits apply.
 * The web app shows or hides whole areas based on these flags.
 *
 * Community default: OPEN_SOURCE_PLAN for every platform, no usage tracking, no limits.
 * A plugin that implements a feature (for example API keys) usually also
 * provides this port to turn the matching flag on (apiKeysEnabled).
 */
export type PlanPort = {
    getPlan(params: { platformId: string }): Promise<PlatformPlan>
    onPlatformCreated(params: { platformId: string }): Promise<PlatformPlan>
    updatePlan(params: { platformId: string, changes: Partial<PlatformPlanLimits> }): Promise<void>
    getUsage(params: { platformId: string }): Promise<PlatformUsage>

    /** Throws ActivepiecesError(QUOTA_EXCEEDED) when adding `additional` units would pass the limit. */
    assertWithinLimit(params: { platformId: string, projectId?: string, metric: PlatformUsageMetric, additional?: number }): Promise<void>
}

export const planPort = definePort<PlanPort>('plan', communityPlan)
