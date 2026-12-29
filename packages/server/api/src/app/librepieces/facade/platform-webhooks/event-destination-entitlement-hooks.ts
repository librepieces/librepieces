import { PlatformId, tryCatch } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { EventDestinationHooks } from '../../../event-destinations/event-destinations-hooks'
import { platformService } from '../../../platform/platform.service'

export const eventDestinationEntitlementHooks = (log: FastifyBaseLogger): EventDestinationHooks => ({
    async doesPlatformHaveEventStreamingEnabled({ platformId }) {
        return isEventStreamingEnabled({ log, platformId })
    },
    async fetchPlatformIdsWithEventStreamingEnabled({ platformIds }) {
        const enabled = await Promise.all(platformIds.map(async (platformId) => ({
            platformId,
            enabled: await isEventStreamingEnabled({ log, platformId }),
        })))
        return enabled.filter((entry) => entry.enabled).map((entry) => entry.platformId)
    },
})

async function isEventStreamingEnabled({ log, platformId }: IsEventStreamingEnabledParams): Promise<boolean> {
    const { data: platform, error } = await tryCatch(() => platformService(log).getOneWithPlanOrThrow(platformId))
    if (error !== null) {
        log.warn({ error, platform: { id: platformId } }, '[eventDestinationEntitlementHooks] Could not read the platform plan, event streaming is treated as off')
        return false
    }
    return platform.plan.eventStreamingEnabled
}

type IsEventStreamingEnabledParams = {
    log: FastifyBaseLogger
    platformId: PlatformId
}
