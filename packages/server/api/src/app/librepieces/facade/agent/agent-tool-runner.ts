import { ActivepiecesError, ErrorCode, isNil, spreadIfDefined, tryCatch } from '@activepieces/core-utils'
import { aiUtils } from '@activepieces/server-utils'
import { McpToolResult, ResolvedAgentFlowTool, WorkerJobType } from '@activepieces/shared'
import { JSONSchema7 } from '@ai-sdk/provider'
import { generateText, jsonSchema, tool } from 'ai'
import { FastifyBaseLogger } from 'fastify'
import { z } from 'zod'
import { aiProviderService } from '../../../ai/ai-provider-service'
import { aiRpcHandlers } from '../../../ai/ai-rpc-handlers'
import { appConnectionService } from '../../../app-connection/app-connection-service/app-connection-service'
import { flowRepo } from '../../../flows/flow/flow.repo'
import { flowService } from '../../../flows/flow/flow.service'
import { knowledgeBaseService } from '../../../knowledge-base/knowledge-base.service'
import { extractMcpTriggerInput, resolveRunnableFlow, runFlowAsTool } from '../../../mcp/mcp-server-builder'
import { mcpToolInput } from '../../../mcp/mcp-tool-input'
import { CodeActionRunResult, executeCodeActionRun, executePieceActionRun } from '../../../mcp/tools/flow-run-utils'
import { mcpUtils } from '../../../mcp/tools/mcp-utils'
import { projectService } from '../../../project/project-service'
import { QueueName } from '../../../workers/job'
import { jobQueue } from '../../../workers/job-queue/job-queue'
import { workerCapacity } from '../../../workers/machine/worker-capacity'
import { workerGroupRouting } from '../../../workers/worker-groups/worker-group-routing'

export const agentToolRunner = (log: FastifyBaseLogger) => ({
    async runPieceAction({ projectId, pieceName, pieceVersion, actionName, input, connectionExternalId }: RunPieceActionParams): Promise<McpToolResult> {
        if (await noWorkerSlotFree({ projectId, log })) {
            return NO_FREE_WORKER_SLOT_RESULT
        }
        return executePieceActionRun({
            projectId,
            pieceName,
            ...spreadIfDefined('pieceVersion', pieceVersion),
            actionName,
            input,
            ...spreadIfDefined('connectionExternalId', connectionExternalId),
            log,
        })
    },

    async runPieceTool({ platformId, projectId, pieceName, pieceVersion, actionName, instruction, pinnedInput, connectionExternalId, model }: RunPieceToolParams): Promise<PieceToolOutcome> {
        const lookup = await mcpUtils.lookupPieceComponent({ pieceName, componentName: actionName, componentType: 'action', projectId, platformId, version: pieceVersion, log })
        if ('error' in lookup && lookup.error) {
            return { result: lookup.error, resolvedInput: pinnedInput, actionDisplayName: actionName }
        }
        const action = lookup.component
        const open = Object.entries(action.props).filter(([name, prop]) => name !== 'auth' && !(name in pinnedInput) && String(prop.type) !== 'MARKDOWN')
        const filled = open.length === 0 ? {} : await fillInput({ platformId, projectId, instruction, actionDisplayName: action.displayName, actionDescription: action.description, props: open.map(([name, prop]) => ({ name, displayName: prop.displayName, description: prop.description ?? '', required: prop.required, type: prop.type })), model, log })
        const resolvedInput = { ...filled, ...pinnedInput }
        if (await noWorkerSlotFree({ projectId, platformId, log })) {
            return { result: NO_FREE_WORKER_SLOT_RESULT, resolvedInput, actionDisplayName: action.displayName }
        }
        const result = await executePieceActionRun({
            projectId,
            pieceName,
            pieceVersion,
            actionName,
            input: resolvedInput,
            ...spreadIfDefined('connectionExternalId', connectionExternalId),
            log,
        })
        return { result, resolvedInput, actionDisplayName: action.displayName }
    },

    async resolveFlowTools({ projectId, tools }: { projectId: string, tools: { toolName: string, externalFlowId: string, flowDisplayName?: string }[] }): Promise<ResolvedAgentFlowTool[]> {
        const resolved = await Promise.all(tools.map(async (configured) => {
            const flow = await loadRunnableFlow({ projectId, externalFlowId: configured.externalFlowId, log })
            if (isNil(flow)) {
                return null
            }
            const trigger = extractMcpTriggerInput(flow)
            const inputSchema = z.toJSONSchema(z.object(mcpToolInput.modelInputShape({ properties: trigger.mcpInputs })))
            return {
                toolName: configured.toolName,
                flowId: flow.id,
                flowVersionId: flow.version.id,
                description: trigger.toolDescription.length > 0 ? trigger.toolDescription : `Run the "${configured.flowDisplayName ?? flow.version.displayName}" flow`,
                inputSchema,
                returnsResponse: trigger.returnsResponse,
            }
        }))
        return resolved.flatMap((entry) => isNil(entry) ? [] : [entry])
    },

    async runFlowTool({ projectId, flowId, toolInput }: { projectId: string, flowId: string, toolInput: Record<string, unknown> }): Promise<McpToolResult> {
        const found = await flowService(log).getOnePopulated({ id: flowId, projectId })
        if (isNil(found)) {
            return { content: [{ type: 'text', text: '❌ That flow is gone from this project.' }], isError: true }
        }
        const flow = await resolveRunnableFlow({ flow: found, projectId, log })
        const trigger = extractMcpTriggerInput(flow)
        if (trigger.returnsResponse && await noWorkerSlotFree({ projectId, log })) {
            return NO_FREE_WORKER_SLOT_RESULT
        }
        return runFlowAsTool({ flow, properties: trigger.mcpInputs, payload: toolInput, returnsResponse: trigger.returnsResponse, log })
    },

    async searchKnowledgeBase({ platformId, projectId, knowledgeBaseFileId, query }: { platformId: string, projectId: string, knowledgeBaseFileId: string, query: string }): Promise<McpToolResult> {
        const service = knowledgeBaseService(log)
        await service.getFileOrThrow({ projectId, id: knowledgeBaseFileId })
        const embedder = await service.embedderFor({ projectId, platformId })
        const [queryEmbedding] = await embedder.embedFn([query])
        if (isNil(queryEmbedding)) {
            return { content: [{ type: 'text', text: 'The search query could not be embedded.' }], isError: true }
        }
        const results = await service.search({ projectId, knowledgeBaseFileIds: [knowledgeBaseFileId], queryEmbedding, limit: KNOWLEDGE_BASE_RESULTS, embeddedWith: embedder.embeddedWith })
        if (results.length === 0) {
            return { content: [{ type: 'text', text: 'No matching passages were found.' }] }
        }
        return {
            content: [{ type: 'text', text: results.map((result, index) => `[${index + 1}] (score ${result.score.toFixed(2)})\n${result.content}`).join('\n\n') }],
            structuredContent: { results: results.map((result) => ({ content: result.content, score: result.score, chunkIndex: result.chunkIndex })) },
        }
    },

    async resumeFlowStep({ projectId, flowRunId, waitpointId, output }: { projectId: string, flowRunId: string, waitpointId: string, output: unknown }): Promise<void> {
        await aiRpcHandlers(log).resumeAiStep({ projectId, flowRunId, waitpointId, output })
    },

    async runCode({ projectId, code, packageJson, input }: { projectId: string, code: string, packageJson?: string, input: Record<string, unknown> }): Promise<CodeActionRunResult> {
        if (await noWorkerSlotFree({ projectId, log })) {
            return { status: 'internal_error', errorMessage: NO_FREE_WORKER_SLOT_MESSAGE }
        }
        return executeCodeActionRun({ projectId, code, ...spreadIfDefined('packageJson', packageJson), input, log })
    },

    async revalidateConnection({ platformId, projectId, connectionId }: { platformId: string, projectId: string, connectionId: string }): Promise<{ status: string }> {
        if (await noWorkerSlotFree({ projectId, platformId, log })) {
            throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: NO_FREE_WORKER_SLOT_MESSAGE } }, NO_FREE_WORKER_SLOT_MESSAGE)
        }
        const connection = await appConnectionService(log).revalidate({ id: connectionId, projectId, platformId })
        return { status: connection.status }
    },
})

async function noWorkerSlotFree({ projectId, platformId, log }: { projectId: string, platformId?: string, log: FastifyBaseLogger }): Promise<boolean> {
    const deadline = Date.now() + NESTED_RUN_SLOT_WAIT_MS
    const routed = await tryCatch(async () => workerGroupRouting.resolveQueueForJob({
        platformId: platformId ?? await projectService(log).getPlatformId(projectId),
        projectId,
        jobType: WorkerJobType.EXECUTE_ACTION,
        log,
    }))
    if (routed.error !== null || routed.data !== QueueName.WORKER_JOBS) {
        return false
    }
    while (await everySlotHoldsAnAgentRun({ queueName: routed.data, log })) {
        if (Date.now() >= deadline) {
            log.warn({ project: { id: projectId } }, '[agentToolRunner] Every worker slot holds an agent run, the tool cannot start')
            return true
        }
        await new Promise((resolve) => setTimeout(resolve, NESTED_RUN_SLOT_POLL_MS))
    }
    return false
}

async function everySlotHoldsAnAgentRun({ queueName, log }: { queueName: string, log: FastifyBaseLogger }): Promise<boolean> {
    const checked = await tryCatch(async () => {
        const { shared } = await workerCapacity.get()
        if (shared.slots === 0) {
            return false
        }
        const queue = await jobQueue(log).getOrCreateQueue({ queueName })
        const active = await queue.getActive()
        const agentRuns = active.filter((job) => isAgentRunJobData(job.data)).length
        return agentRuns >= shared.slots
    })
    if (checked.error !== null) {
        log.warn({ error: checked.error }, '[agentToolRunner] Could not read the worker slots, running the tool anyway')
        return false
    }
    return checked.data
}

function isAgentRunJobData(data: unknown): boolean {
    return isRecord(data) && data['jobType'] === WorkerJobType.EXECUTE_AGENT_RUN
}

async function loadRunnableFlow({ projectId, externalFlowId, log }: { projectId: string, externalFlowId: string, log: FastifyBaseLogger }) {
    const row = await flowRepo().findOne({ select: ['id'], where: { projectId, externalId: externalFlowId } })
    if (isNil(row)) {
        return null
    }
    const flow = await flowService(log).getOnePopulated({ id: row.id, projectId })
    return isNil(flow) ? null : resolveRunnableFlow({ flow, projectId, log })
}

async function fillInput({ platformId, projectId, instruction, actionDisplayName, actionDescription, props, model, log }: FillInputParams): Promise<Record<string, unknown>> {
    const scope = { type: 'project' as const, projectId }
    const credentials = isNil(model.providerConfigId)
        ? await aiProviderService(log).getChatProvider({ platformId, scope })
        : await aiProviderService(log).findKeyConfig({ platformId, configId: model.providerConfigId, scope })
    if (isNil(credentials)) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: 'No AI provider can work out the inputs for this action' } })
    }
    const properties: Record<string, JSONSchema7> = Object.fromEntries(props.map((prop) => [prop.name, { description: `${prop.displayName}${prop.description.length > 0 ? `: ${prop.description}` : ''} (${prop.type})` }]))
    const schema: JSONSchema7 = { type: 'object', properties, required: props.filter((prop) => prop.required).map((prop) => prop.name), additionalProperties: false }
    const languageModel = aiUtils.createModel({ credentials, modelId: model.modelId, billing: null, platformId, providerConfigId: credentials.configId })
    const outcome = await tryCatch(() => generateText({
        model: languageModel,
        tools: { setInput: tool({ description: `Set the inputs of the "${actionDisplayName}" action`, inputSchema: jsonSchema<Record<string, unknown>>(schema), execute: async (value) => value }) },
        toolChoice: 'required',
        instructions: `You fill the inputs of the "${actionDisplayName}" action. ${actionDescription} Use only values the instruction gives or clearly implies; leave out optional inputs you have no value for.`,
        prompt: instruction,
    }))
    if (outcome.error !== null) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: `Could not work out the inputs for ${actionDisplayName}: ${outcome.error.message}` } })
    }
    const [call] = outcome.data.toolCalls
    return isNil(call) || !isRecord(call.input) ? {} : call.input
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const KNOWLEDGE_BASE_RESULTS = 5
const NESTED_RUN_SLOT_WAIT_MS = 20_000
const NESTED_RUN_SLOT_POLL_MS = 1_000
const NO_FREE_WORKER_SLOT_MESSAGE = 'No worker slot is free to run this tool: every worker slot is busy with an AI agent run, including this one. Ask the server admin to raise AP_WORKER_CONCURRENCY above the number of agent runs at the same time (or add a worker), then try again.'
const NO_FREE_WORKER_SLOT_RESULT: McpToolResult = { content: [{ type: 'text', text: `❌ ${NO_FREE_WORKER_SLOT_MESSAGE}` }], isError: true }

type RunPieceActionParams = {
    projectId: string
    pieceName: string
    pieceVersion?: string
    actionName: string
    input: Record<string, unknown>
    connectionExternalId?: string
}

type RunPieceToolParams = {
    platformId: string
    projectId: string
    pieceName: string
    pieceVersion: string
    actionName: string
    instruction: string
    pinnedInput: Record<string, unknown>
    connectionExternalId?: string
    model: { providerConfigId?: string, modelId: string }
}

type FillInputParams = {
    platformId: string
    projectId: string
    instruction: string
    actionDisplayName: string
    actionDescription: string
    props: { name: string, displayName: string, description: string, required: boolean, type: string }[]
    model: { providerConfigId?: string, modelId: string }
    log: FastifyBaseLogger
}

type PieceToolOutcome = {
    result: McpToolResult
    resolvedInput: Record<string, unknown>
    actionDisplayName: string
}
