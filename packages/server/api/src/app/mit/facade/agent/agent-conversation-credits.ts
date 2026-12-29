import { FastifyBaseLogger } from 'fastify'
import { AiUsageHooks } from '../../../ai/ai-usage-hooks'

export const agentConversationCreditsHooks = (_log: FastifyBaseLogger): AiUsageHooks => ({
    async addConversationCredits(): Promise<void> {
        return
    },
    async unpinConversationsFromKey(): Promise<void> {
        return
    },
})
