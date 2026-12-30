import { FastifyBaseLogger } from 'fastify'
import { McpToolHooks } from '../../../../mcp/mcp-tool-hooks'

export const agentMcpTools = (_log: FastifyBaseLogger): McpToolHooks => ({
    editionTools: () => [],
})
