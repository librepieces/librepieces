import { FastifyBaseLogger } from 'fastify'
import { pluginAgents } from '../../plugin-host/agents'

export const agentRetention = (log: FastifyBaseLogger) => ({
    async deleteStaleFlowStepConversations(): Promise<void> {
        await pluginAgents.sweep({ kind: 'retention', log })
    },
})
