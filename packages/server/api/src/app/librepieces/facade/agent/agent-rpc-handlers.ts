import { FastifyBaseLogger } from 'fastify'
import { AgentRpcHandlers, pluginAgents } from '../../plugin-host/agents'

export const agentRpcHandlers = (log: FastifyBaseLogger): AgentRpcHandlers => pluginAgents.rpcHandlers({ log })
