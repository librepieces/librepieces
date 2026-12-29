import { tryCatchSync } from '@activepieces/core-utils'
import { FastifyReply, FastifyRequest } from 'fastify'

export const malformedRequest = {
    async reject(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
        const message = problemOf({ url: request.url })
        if (message === null) {
            return undefined
        }
        return reply.status(400).send({ code: 'VALIDATION', params: { message } })
    },
}

function problemOf({ url }: { url: string }): string | null {
    const queryStart = url.indexOf('?')
    const rawPath = queryStart === -1 ? url : url.slice(0, queryStart)
    const rawQuery = queryStart === -1 ? '' : url.slice(queryStart + 1)
    const { data: path, error } = tryCatchSync(() => decodeURIComponent(rawPath))
    if (error !== null || CONTROL_CHARACTERS.test(path)) {
        return 'Invalid request path'
    }
    if (ENCODED_NUL.test(rawQuery) || rawQuery.includes('\u0000')) {
        return 'Invalid query parameter'
    }
    return null
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
const ENCODED_NUL = /%00/i
