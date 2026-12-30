import { ActivepiecesError, AiProviderCredentials, apId, ErrorCode, isNil, spreadIfDefined, tryCatch } from '@activepieces/core-utils'
import { AgentConfigResponse, AgentModelCandidate, AgentRunSource, ExecuteAgentRunJobData, ExecutePersonalizationResearchJobData, FileCompression, FileType, GetProviderConfigResponse, LATEST_JOB_DATA_SCHEMA_VERSION, PersonalizationConfigResponse, ReadFlowStepFileResponse, WebsocketClientEvent, WorkerJobType, WorkerToApiContract } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import type { ProviderScope } from '../../ai/ai-key-scope'
import { FeatureNotAvailableError } from '../ports/port'
import { AgentHandlers, AgentModelChoice, AgentProject, AgentRunConfig, AgentsExtensionPoint, AgentStoredFile, isPluginError } from '../sdk/server'

let handlers: AgentHandlers = {}
let providedBy: string | null = null

export const pluginAgents = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): AgentsExtensionPoint {
        return {
            provide: (provided) => {
                if (!isNil(providedBy) && providedBy !== pluginId) {
                    throw new Error(`[pluginHost] Agents are already provided by plugin ${providedBy}`)
                }
                providedBy = pluginId
                handlers = { ...handlers, ...provided }
            },
            enqueueRun: async ({ job }) => {
                const data = ExecuteAgentRunJobData.parse({ ...job, schemaVersion: LATEST_JOB_DATA_SCHEMA_VERSION, jobType: WorkerJobType.EXECUTE_AGENT_RUN })
                const { jobQueue, JobType } = await lazy.jobQueue()
                await jobQueue(log).add({ id: job.runId, type: JobType.ONE_TIME, data })
            },
            cancelQueuedRun: async ({ runId, platformId, projectId }) => {
                const { jobQueue } = await lazy.jobQueue()
                return jobQueue(log).cancelAndReportNeverStarted({ jobId: runId, platformId, projectId, jobType: WorkerJobType.EXECUTE_AGENT_RUN })
            },
            enqueuePersonalization: async ({ job }) => {
                const data = ExecutePersonalizationResearchJobData.parse({ ...job, schemaVersion: LATEST_JOB_DATA_SCHEMA_VERSION, jobType: WorkerJobType.EXECUTE_PERSONALIZATION_RESEARCH })
                const { jobQueue, JobType } = await lazy.jobQueue()
                await jobQueue(log).add({ id: apId(), type: JobType.ONE_TIME, data })
            },
            emitChatEvent: ({ userId, conversationId, runId, event }) => {
                emitToUser({ userId, event: WebsocketClientEvent.CHAT_MESSAGE_CHUNK, payload: { conversationId, ...spreadIfDefined('runId', runId ?? undefined), ...event }, log })
            },
            emitPersonalizationProgress: ({ userId, event }) => {
                emitToUser({ userId, event: WebsocketClientEvent.CHAT_PERSONALIZATION_PROGRESS, payload: event, log })
            },
            userProjects: async ({ platformId, userId }) => userProjects({ platformId, userId, log }),
            storeFile: async ({ platformId, projectId, conversationId, data, mediaType, fileName }) => {
                const { fileService } = await lazy.files()
                const file = await fileService(log).save({
                    platformId,
                    ...spreadIfDefined('projectId', projectId ?? undefined),
                    data: Buffer.from(data),
                    size: data.length,
                    type: CHAT_FILE_TYPE,
                    ...spreadIfDefined('fileName', fileName ?? undefined),
                    compression: FileCompression.NONE,
                    metadata: { mimeType: mediaType, mimetype: mediaType, conversationId, source: CHAT_FILE_SOURCE },
                })
                return { fileId: file.id, url: await readUrl({ platformId, fileId: file.id }) }
            },
            fileUrl: async ({ platformId, fileId }) => readUrl({ platformId, fileId }),
            loadFile: async ({ platformId, conversationId, fileId }) => {
                const { fileService } = await lazy.files()
                const file = await fileService(log).getDataOrThrow({ platformId, fileId, type: CHAT_FILE_TYPE })
                if (file.metadata?.['conversationId'] !== conversationId) {
                    throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'file', entityId: fileId, message: 'File not found in this conversation' } })
                }
                return {
                    data: new Uint8Array(file.data),
                    ...spreadIfDefined('mimeType', file.metadata?.['mimeType']),
                    ...spreadIfDefined('fileName', file.fileName),
                }
            },
            deleteConversationFiles: async ({ platformId, conversationId }) => {
                const { fileRepo } = await lazy.files()
                await fileRepo().createQueryBuilder()
                    .delete()
                    .where('"platformId" = :platformId', { platformId })
                    .andWhere('"type" = :type', { type: CHAT_FILE_TYPE })
                    .andWhere('"metadata"->>\'conversationId\' = :conversationId', { conversationId })
                    .andWhere('"metadata"->>\'source\' = :source', { source: CHAT_FILE_SOURCE })
                    .execute()
            },
            resumeFlowStep: async (params) => (await toolRunner({ log })).resumeFlowStep(params),
            runPieceAction: async (params) => (await toolRunner({ log })).runPieceAction(params),
            runPieceTool: async (params) => (await toolRunner({ log })).runPieceTool(params),
            resolveFlowTools: async (params) => (await toolRunner({ log })).resolveFlowTools(params),
            runFlowTool: async (params) => (await toolRunner({ log })).runFlowTool(params),
            searchKnowledgeBase: async (params) => (await toolRunner({ log })).searchKnowledgeBase(params),
            runCode: async (params) => (await toolRunner({ log })).runCode(params),
            revalidateConnection: async (params) => (await toolRunner({ log })).revalidateConnection(params),
        }
    },

    rpcHandlers({ log }: { log: FastifyBaseLogger }): AgentRpcHandlers {
        return {
            getAgentConfig: async (input) => {
                const config = await call({ name: 'getRunConfig', run: (provided) => provided.getRunConfig?.(input) })
                return agentConfigResponse({ config, platformId: input.platformId, userId: input.userId, log })
            },
            saveAgentMessages: async (input) => call({ name: 'saveMessages', run: (provided) => provided.saveMessages?.(input) }),
            beginAgentTask: async (input) => call({ name: 'beginTask', run: (provided) => provided.beginTask?.(input) }),
            finishAgentTask: async (input) => call({ name: 'finishTask', run: (provided) => provided.finishTask?.(input) }),
            saveAgentFile: async (input) => call({ name: 'saveFile', run: (provided) => provided.saveFile?.(input) }),
            readAgentFile: async (input) => toReadFileResponse({ file: await call({ name: 'readFile', run: (provided) => provided.readFile?.(input) }) }),
            updateAgentProgress: async (input) => call({ name: 'updateProgress', run: (provided) => provided.updateProgress?.(input) }),
            heartbeatAgentConversation: async (input) => call({ name: 'heartbeat', run: (provided) => provided.heartbeat?.(input) }),
            agentCreditsLeft: async (input) => call({ name: 'creditsLeft', run: (provided) => provided.creditsLeft?.(input) }),
            updateProjectContext: async (input) => call({ name: 'updateProjectContext', run: (provided) => provided.updateProjectContext?.(input) }),
            executeAgentTool: async (input) => call({ name: 'executeTool', run: (provided) => provided.executeTool?.(input) }),
            executePieceTool: async (input) => call({ name: 'executePieceTool', run: (provided) => provided.executePieceTool?.(input) }),
            executeKnowledgeBaseTool: async (input) => call({ name: 'executeKnowledgeBaseTool', run: (provided) => provided.executeKnowledgeBaseTool?.(input) }),
            executeFlowTool: async (input) => call({ name: 'executeFlowTool', run: (provided) => provided.executeFlowTool?.(input) }),
            updateFlowStepProgress: async (input) => call({ name: 'updateFlowStepProgress', run: (provided) => provided.updateFlowStepProgress?.(input) }),
            resumeFlowStep: async (input) => call({ name: 'resumeFlowStep', run: (provided) => provided.resumeFlowStep?.(input) }),
            sendAgentEmail: async (input) => call({ name: 'sendEmail', run: (provided) => provided.sendEmail?.(input) }),
        }
    },

    personalizationHandlers({ log }: { log: FastifyBaseLogger }): PersonalizationRpcHandlers {
        return {
            getConfigForWorker: async (input) => {
                const config = await call({ name: 'personalizationConfig', run: (provided) => provided.personalizationConfig?.(input).then((value) => ({ value })) })
                if (isNil(config.value)) {
                    return { claimed: false }
                }
                const model = await resolveModel({ platformId: input.platformId, projectId: config.value.projectId, choice: EMPTY_CHOICE, log })
                return {
                    claimed: true,
                    credentials: model.credentials,
                    modelId: model.modelId,
                    fastModelId: model.fastModelId,
                    user: config.value.user,
                    platformName: config.value.platformName,
                    website: config.value.website,
                    companyText: config.value.companyText,
                    role: config.value.role,
                    companyProfile: config.value.companyProfile,
                    webSearch: null,
                }
            },
            getPrefillConfigForWorker: async (input) => call({ name: 'personalizationPrefillConfig', run: (provided) => provided.personalizationPrefillConfig?.(input) }),
            saveResult: async (input) => call({ name: 'savePersonalizationResult', run: (provided) => provided.savePersonalizationResult?.(input) }),
            savePrefill: async (input) => call({ name: 'savePersonalizationPrefill', run: (provided) => provided.savePersonalizationPrefill?.(input) }),
            sendProgress: async (input) => call({ name: 'sendPersonalizationProgress', run: (provided) => provided.sendPersonalizationProgress?.(input) }),
        }
    },

    async sweep({ kind, log }: { kind: 'stale-conversations' | 'retention', log: FastifyBaseLogger }): Promise<void> {
        const pending = kind === 'stale-conversations' ? handlers.sweepStaleConversations?.() : handlers.sweepRetention?.()
        if (isNil(pending)) {
            return
        }
        const { error } = await tryCatch(() => pending)
        if (!isNil(error)) {
            log.error({ error, sweep: kind }, '[pluginHost] Agents sweep failed')
        }
    },

    async assertAgentsResolve({ projectId, agentExternalIds }: { projectId: string, agentExternalIds: string[] }): Promise<void> {
        if (agentExternalIds.length === 0) {
            return
        }
        const pending = handlers.assertAgentsResolve?.({ projectId, agentExternalIds })
        if (isNil(pending)) {
            return
        }
        await translated({ run: () => pending })
    },
}

async function call<R>({ name, run }: { name: keyof AgentHandlers, run: (provided: AgentHandlers) => Promise<R> | undefined }): Promise<R> {
    const pending = run(handlers)
    if (isNil(pending)) {
        throw new FeatureNotAvailableError(`agents.${name}`)
    }
    return translated({ run: () => pending })
}

async function translated<R>({ run }: { run: () => Promise<R> }): Promise<R> {
    const result = await tryCatch(run)
    if (result.error !== null) {
        throw toActivepiecesError({ error: result.error })
    }
    return result.data
}

function toActivepiecesError({ error }: { error: unknown }): unknown {
    if (!isPluginError(error)) {
        return error
    }
    const message = error.message
    switch (error.code) {
        case ErrorCode.AGENT_RUN_SUPERSEDED:
            return new ActivepiecesError({ code: ErrorCode.AGENT_RUN_SUPERSEDED, params: { message } })
        case ErrorCode.ENTITY_NOT_FOUND:
            return new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { message, ...spreadIfDefined('entityType', stringParam({ params: error.params, key: 'entityType' })) } })
        case ErrorCode.AUTHORIZATION:
            return new ActivepiecesError({ code: ErrorCode.AUTHORIZATION, params: { message } })
        default:
            return new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message } })
    }
}

function stringParam({ params, key }: { params: Record<string, unknown>, key: string }): string | undefined {
    const value = params[key]
    return typeof value === 'string' ? value : undefined
}

async function toolRunner({ log }: { log: FastifyBaseLogger }) {
    const { agentToolRunner } = await import('../facade/agent/agent-tool-runner')
    return agentToolRunner(log)
}

function emitToUser({ userId, event, payload, log }: { userId: string, event: WebsocketClientEvent, payload: unknown, log: FastifyBaseLogger }): void {
    lazy.websockets()
        .then(({ websocketService }) => websocketService.to(userId).emit(event, payload))
        .catch((error: unknown) => log.warn({ error, event }, '[pluginHost] Could not emit the agents socket event'))
}

async function readUrl({ platformId, fileId }: { platformId: string, fileId: string }): Promise<string> {
    const { filesService } = await import('../../file/files-service')
    return filesService.constructReadUrl({ fileId, fileType: CHAT_FILE_TYPE, platformId })
}

function toReadFileResponse({ file }: { file: AgentStoredFile }): ReadFlowStepFileResponse {
    return {
        data: Buffer.from(file.data),
        ...spreadIfDefined('mimeType', file.mimeType),
        ...spreadIfDefined('fileName', file.fileName),
    }
}

async function userProjects({ platformId, userId, log }: { platformId: string, userId: string, log: FastifyBaseLogger }): Promise<AgentProject[]> {
    const { userService } = await import('../../user/user-service')
    const { projectService } = await import('../../project/project-service')
    const user = await userService(log).getOneOrFail({ id: userId })
    if (user.platformId !== platformId) {
        return []
    }
    const projects = await projectService(log).getAllForUser({ platformId, userId, isPrivileged: userService(log).isUserPrivileged(user) })
    return projects.map((project) => ({ id: project.id, displayName: project.displayName, type: project.type }))
}

async function agentConfigResponse({ config, platformId, userId, log }: { config: AgentRunConfig, platformId: string, userId: string, log: FastifyBaseLogger }): Promise<AgentConfigResponse> {
    const model = await resolveModel({ platformId, projectId: config.projectId, choice: config.model, log })
    const mcpCredentials = config.mcp ? await chatMcpCredentials({ platformId, userId, log }) : null
    return {
        ...model,
        ...spreadIfDefined('agentId', config.agentId),
        ...spreadIfDefined('projectId', config.projectId ?? undefined),
        systemPrompt: config.systemPrompt,
        messages: config.messages,
        allMessages: config.allMessages,
        previousUiMessages: config.previousUiMessages,
        ...spreadIfDefined('readsData', config.readsData),
        mcpCredentials,
        projects: config.projects,
        guides: config.guides,
        ...spreadIfDefined('taskSystemPrompt', config.taskSystemPrompt),
        aiTools: await enabledAiTools({ platformId, log }),
        emailEnabled: config.emailEnabled,
        agentsAvailable: config.agentsAvailable,
        userEmail: config.userEmail,
        source: toRunSource({ value: config.source }),
    }
}

async function chatMcpCredentials({ platformId, userId, log }: { platformId: string, userId: string, log: FastifyBaseLogger }): Promise<AgentConfigResponse['mcpCredentials']> {
    const { mcpOAuthTokenService } = await import('../../mcp/oauth/token/mcp-oauth-token.service')
    const { domainHelper } = await import('../../helper/domain-helper')
    const issued = await tryCatch(() => mcpOAuthTokenService.issueChatTurnAccessToken({ userId, platformId, projectId: null }))
    if (issued.error !== null) {
        log.warn({ error: issued.error }, '[pluginHost] Could not issue the chat MCP token, the run has no platform tools')
        return null
    }
    return { mcpServerUrl: domainHelper.getMcpUrl({ path: '/mcp/platform' }), mcpToken: issued.data }
}

async function enabledAiTools({ platformId, log }: { platformId: string, log: FastifyBaseLogger }): Promise<AgentConfigResponse['aiTools']> {
    const { aiToolConfigService } = await import('../../ai/ai-tool-config-service')
    const enabled = await tryCatch(() => aiToolConfigService(log).getEnabledTools({ platformId }))
    if (enabled.error !== null) {
        log.warn({ error: enabled.error }, '[pluginHost] Could not read the AI capabilities, the run has no web search, scraping or image tools')
        return {}
    }
    return enabled.data
}

function toRunSource({ value }: { value: string }): AgentRunSource {
    return Object.values(AgentRunSource).find((source) => source === value) ?? AgentRunSource.CHAT
}

async function resolveModel({ platformId, projectId, choice, log }: { platformId: string, projectId: string | null, choice: AgentModelChoice, log: FastifyBaseLogger }): Promise<ResolvedModel> {
    const { platformModelTierService } = await lazy.ai()
    const scope: ProviderScope = isNil(projectId) ? { type: 'platform' } : { type: 'project', projectId }
    const tierId = choice.modelTierId ?? (isNil(choice.providerConfigId) ? (await platformModelTierService.getDefaultForRun({ platformId, scope }))?.tier.id ?? null : null)
    if (!isNil(tierId)) {
        return resolveTier({ platformId, tierId, scope, log })
    }
    return resolveKey({ platformId, scope, choice, log })
}

async function resolveTier({ platformId, tierId, scope, log }: { platformId: string, tierId: string, scope: ProviderScope, log: FastifyBaseLogger }): Promise<ResolvedModel> {
    const { aiModelCandidates, platformModelTierService } = await lazy.ai()
    const { tier, candidates } = await aiModelCandidates(log).resolveConfigs({ platformId, tierId, scope })
    const thinkingBudget = tier.thinkingBudget ?? DEFAULT_THINKING_BUDGET
    const [main] = candidates
    if (isNil(main)) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: `No model in tier "${tier.name}" can run` } })
    }
    const fastTier = await platformModelTierService.getFastForRun({ platformId, scope })
    const fast = isNil(fastTier) ? undefined : (await aiModelCandidates(log).configsFor({ platformId, forRun: fastTier })).candidates[0]
    const fastCandidate = isNil(fast) || isNil(fastTier) ? undefined : toCandidate({ config: fast.config, modelId: fast.modelId, status: fast.status, thinkingBudget: fastTier.tier.thinkingBudget ?? DEFAULT_THINKING_BUDGET })
    return {
        credentials: toCredentials({ config: main.config }),
        providerConfigId: main.config.configId,
        modelId: main.modelId,
        fastModelId: fast?.modelId ?? main.modelId,
        tier: { id: tier.id, thinkingBudget, modelId: main.modelId },
        platformTier: { id: tier.id, name: tier.name },
        candidates: candidates.map((candidate) => toCandidate({ config: candidate.config, modelId: candidate.modelId, status: candidate.status, thinkingBudget })),
        ...spreadIfDefined('fastCandidate', fastCandidate),
    }
}

async function resolveKey({ platformId, scope, choice, log }: { platformId: string, scope: ProviderScope, choice: AgentModelChoice, log: FastifyBaseLogger }): Promise<ResolvedModel> {
    const { aiProviderService } = await lazy.ai()
    const config = isNil(choice.providerConfigId)
        ? await aiProviderService(log).getChatProvider({ platformId, scope })
        : await aiProviderService(log).findKeyConfig({ platformId, configId: choice.providerConfigId, scope })
    if (isNil(config)) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: NO_PROVIDER_MESSAGE } })
    }
    const modelId = choice.modelName ?? (await aiProviderService(log).suggestModelsForConfig({ platformId, configId: config.configId }))[0]
    if (isNil(modelId)) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: NO_MODEL_MESSAGE } })
    }
    aiProviderService(log).assertKeyAllowsModel({ key: config, modelId })
    return {
        credentials: toCredentials({ config }),
        providerConfigId: config.configId,
        modelId,
        fastModelId: modelId,
        tier: { id: modelId, thinkingBudget: DEFAULT_THINKING_BUDGET, modelId },
    }
}

function toCredentials({ config }: { config: GetProviderConfigResponse }): AiProviderCredentials {
    return config
}

function toCandidate({ config, modelId, status, thinkingBudget }: { config: GetProviderConfigResponse, modelId: string, status: AgentModelCandidate['status'], thinkingBudget: number }): AgentModelCandidate {
    return { ...config, providerConfigId: config.configId, modelId, status, thinkingBudget }
}

const DEFAULT_THINKING_BUDGET = 10_000
const CHAT_FILE_TYPE = FileType.KNOWLEDGE_BASE
const CHAT_FILE_SOURCE = 'agent-conversation'
const lazy = {
    jobQueue: () => import('../../workers/job-queue/job-queue'),
    websockets: () => import('../../core/websockets.service'),
    files: () => import('../../file/file.service'),
    ai: async () => {
        const [candidates, providers, tiers] = await Promise.all([
            import('../../ai/ai-model-candidates'),
            import('../../ai/ai-provider-service'),
            import('../../ai/platform-model-tier-service'),
        ])
        return { aiModelCandidates: candidates.aiModelCandidates, aiProviderService: providers.aiProviderService, platformModelTierService: tiers.platformModelTierService }
    },
}
const NO_PROVIDER_MESSAGE = 'No AI provider is set up for chat. Ask a platform admin to add one in the AI settings.'
const NO_MODEL_MESSAGE = 'Pick a model for this chat: the AI provider did not suggest one.'
const EMPTY_CHOICE: AgentModelChoice = { modelTierId: null, provider: null, providerConfigId: null, modelName: null }

type ResolvedModel = Pick<AgentConfigResponse, 'credentials' | 'providerConfigId' | 'modelId' | 'fastModelId' | 'tier' | 'platformTier' | 'candidates' | 'fastCandidate'>

export type AgentRpcHandlers = Pick<WorkerToApiContract,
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

export type PersonalizationRpcHandlers = {
    getConfigForWorker(input: Parameters<WorkerToApiContract['getPersonalizationConfig']>[0]): Promise<PersonalizationConfigResponse>
    getPrefillConfigForWorker: WorkerToApiContract['getPersonalizationPrefillConfig']
    saveResult: WorkerToApiContract['savePersonalizationResult']
    savePrefill: WorkerToApiContract['savePersonalizationPrefill']
    sendProgress: WorkerToApiContract['sendPersonalizationProgress']
}
