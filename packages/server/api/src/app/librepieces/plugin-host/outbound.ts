import { safeHttp } from '@activepieces/server-utils'
import { OutboundRequest, OutboundResponse, PluginOutbound } from '../sdk/server'

export const pluginOutbound = {
    forPlugin(): PluginOutbound {
        return {
            request: async (params) => send({ params }),
        }
    },
}

async function send({ params }: { params: OutboundRequest }): Promise<OutboundResponse> {
    const { data, contentType } = bodyOf({ params })
    const response = await safeHttp.axios.request<string>({
        method: params.method,
        url: params.url,
        headers: { ...(contentType === null ? {} : { 'content-type': contentType }), ...(params.headers ?? {}) },
        data,
        timeout: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        responseType: 'text',
        transformResponse: [(raw: unknown) => raw],
        validateStatus: () => true,
        maxRedirects: 0,
    })
    const text = typeof response.data === 'string' ? response.data : ''
    return {
        status: response.status,
        headers: Object.fromEntries(Object.entries(response.headers).flatMap(([name, value]) => typeof value === 'string' ? [[name.toLowerCase(), value]] : [])),
        text,
        json: () => JSON.parse(text),
    }
}

function bodyOf({ params }: { params: OutboundRequest }): { data: string | undefined, contentType: string | null } {
    if (params.json !== undefined) {
        return { data: JSON.stringify(params.json), contentType: 'application/json' }
    }
    if (params.form !== undefined) {
        return { data: new URLSearchParams(params.form).toString(), contentType: 'application/x-www-form-urlencoded' }
    }
    if (params.text !== undefined) {
        return { data: params.text, contentType: 'text/plain' }
    }
    return { data: undefined, contentType: null }
}

const DEFAULT_TIMEOUT_MS = 15_000
