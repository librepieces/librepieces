import { FastifyBaseLogger } from 'fastify'
import { EventDestinationHooks } from '../../../event-destinations/event-destinations-hooks'

export const eventDestinationEntitlementHooks = (_log: FastifyBaseLogger): EventDestinationHooks => ({
    async doesPlatformHaveEventStreamingEnabled(): Promise<boolean> {
        return true
    },
    async fetchPlatformIdsWithEventStreamingEnabled({ platformIds }) {
        return platformIds
    },
})
