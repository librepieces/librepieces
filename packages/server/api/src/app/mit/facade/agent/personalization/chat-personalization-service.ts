import { WorkerToApiContract } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { unavailable } from '../../unavailable'

export const chatPersonalizationService = (_log: FastifyBaseLogger): ChatPersonalizationService =>
    unavailable<ChatPersonalizationService>('chat-personalization')

type ChatPersonalizationService = {
    getConfigForWorker: WorkerToApiContract['getPersonalizationConfig']
    getPrefillConfigForWorker: WorkerToApiContract['getPersonalizationPrefillConfig']
    saveResult: WorkerToApiContract['savePersonalizationResult']
    savePrefill: WorkerToApiContract['savePersonalizationPrefill']
    sendProgress: WorkerToApiContract['sendPersonalizationProgress']
}
