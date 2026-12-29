import { ActivepiecesError, ErrorCode, isNil, spreadIfDefined, tryCatch } from '@activepieces/core-utils'
import { aiUtils } from '@activepieces/server-utils'
import { McpToolResult, ResolvedAgentFlowTool } from '@activepieces/shared'
import { JSONSchema7 } from '@ai-sdk/provider'
import { generateText, jsonSchema, tool } from 'ai'
import { FastifyBaseLogger } from 'fastify'
import { z } from 'zod'
import { aiProviderService } from '../../../ai/ai-provider-service'
import { aiRpcHandlers } from '../../../ai/ai-rpc-handlers'
import { flowRepo } from '../../../flows/flow/flow.repo'
import { flowService } from '../../../flows/flow/flow.service'
import { knowledgeBaseService } from '../../../knowledge-base/knowledge-base.service'
import { extractMcpTriggerInput, resolveRunnableFlow, runFlowAsTool } from '../../../mcp/mcp-server-builder'
import { mcpToolInput } from '../../../mcp/mcp-tool-input'
import { executePieceActionRun } from '../../../mcp/tools/flow-run-utils'
import { mcpUtils } from '../../../mcp/tools/mcp-utils'

export const agentToolRunner = (log: FastifyBaseLogger) => ({
    async runPieceAction({ projectId, pieceName, pieceVersion, actionName, input, connectionExternalId }: RunPieceActionParams): Promise<McpToolResult> {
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
})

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
