import { FastifyBaseLogger } from 'fastify'
import { PublishHooks, PublishRoute } from '../../../../flows/flow/flow-publish-hooks'

export const eeFlowPublishHook = (_log: FastifyBaseLogger): PublishHooks => ({
    async routePublish(): Promise<PublishRoute> {
        return 'PUBLISH_NOW'
    },
    async submitForApproval(): Promise<void> {
        return
    },
})
