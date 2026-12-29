import { FastifyBaseLogger } from 'fastify'

export const personalProjectsService = (log: FastifyBaseLogger) => ({
    async createMissingHandler(data: unknown): Promise<void> {
        log.warn({ data }, '[librepieces] create missing personal projects job ignored: no plugin provides personal projects')
    },
    async summary(_params: { platformId: string }): Promise<{ membersWithoutPersonalProject: number }> {
        return { membersWithoutPersonalProject: 0 }
    },
})
