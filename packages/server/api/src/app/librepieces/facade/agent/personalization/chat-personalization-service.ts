import { FastifyBaseLogger } from 'fastify'
import { PersonalizationRpcHandlers, pluginAgents } from '../../../plugin-host/agents'

export const chatPersonalizationService = (log: FastifyBaseLogger): PersonalizationRpcHandlers => pluginAgents.personalizationHandlers({ log })
