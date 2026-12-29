import { FastifyBaseLogger } from 'fastify'

export const agentRetention = (_log: FastifyBaseLogger) => ({
    async deleteStaleFlowStepConversations(): Promise<void> {
        return
    },
})
