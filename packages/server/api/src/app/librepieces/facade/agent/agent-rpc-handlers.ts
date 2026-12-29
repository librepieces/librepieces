import { WorkerToApiContract } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { unavailable } from '../unavailable'

export const agentRpcHandlers = (_log: FastifyBaseLogger): AgentRpcHandlers => unavailable<AgentRpcHandlers>('agents')

type AgentRpcHandlers = Pick<WorkerToApiContract,
| 'getAgentConfig'
| 'saveAgentMessages'
| 'beginAgentTask'
| 'finishAgentTask'
| 'saveAgentFile'
| 'readAgentFile'
| 'updateAgentProgress'
| 'heartbeatAgentConversation'
| 'agentCreditsLeft'
| 'updateProjectContext'
| 'executeAgentTool'
| 'executePieceTool'
| 'executeKnowledgeBaseTool'
| 'executeFlowTool'
| 'updateFlowStepProgress'
| 'resumeFlowStep'
| 'sendAgentEmail'
>
