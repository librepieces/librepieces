import { tryCatchSync } from '@activepieces/core-utils'
import { AgentMcpTool, buildAuthHeaders, McpProtocol } from '@activepieces/shared'
import { getApiUrl } from '../config/configs'

export const pluginMcp = {
    transport({ tool }: { tool: AgentMcpTool }): PluginMcpTransport | null {
        if (tool.protocol !== McpProtocol.STREAMABLE_HTTP) {
            return null
        }
        const url = internalUrl({ serverUrl: tool.serverUrl })
        if (url === null) {
            return null
        }
        return { type: 'http', url, headers: buildAuthHeaders(tool.auth) }
    },
}

function internalUrl({ serverUrl }: { serverUrl: string }): string | null {
    const { data: url } = tryCatchSync(() => new URL(serverUrl))
    if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
        return null
    }
    const match = PLUGIN_MCP_PATH.exec(url.pathname)
    if (match === null) {
        return null
    }
    return `${getApiUrl()}${match[1]}${url.search}`
}

const PLUGIN_MCP_PATH = /^(?:\/[^?#]*)?\/api\/(v1\/plugins\/[a-z0-9][a-z0-9-]{0,63}\/mcp\/[A-Za-z0-9_-]{1,128})$/

type PluginMcpTransport = {
    type: 'http'
    url: string
    headers: Record<string, string>
}
