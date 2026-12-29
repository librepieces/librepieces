import { GitPushOperationType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { lifecyclePort } from '../../../../ports'

export const gitRepoService = (_log: FastifyBaseLogger) => ({
    async onDeleted({ log, ...payload }: OnDeletedParams): Promise<void> {
        await lifecyclePort.emit('project-resource.deleted', payload, log)
    },
})

type OnDeletedParams = {
    type: GitPushOperationType
    externalId: string
    userId: string
    projectId: string
    platformId: string
    log: FastifyBaseLogger
}
