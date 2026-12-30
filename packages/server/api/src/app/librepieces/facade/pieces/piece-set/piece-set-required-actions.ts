import { isNil } from '@activepieces/core-utils'
import { FlowVersion, RequiredActionsCheckResult, RequiredActionsMode, requiredActionsUtil } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { pieceMetadataService } from '../../../../pieces/metadata/piece-metadata-service'
import { piecesPort } from '../../../ports'

export const pieceSetRequiredActions = (log: FastifyBaseLogger) => ({
    findMissing: async ({ projectId, platformId, flowVersion }: FindMissingParams): Promise<RequiredActionsCheckResult | null> => {
        const rules = await piecesPort.get(log).resolveRequiredActions({ platformId, projectId })
        if (isNil(rules)) {
            return null
        }
        const actionExists = await pieceMetadataService(log).checkActionsExist({ actions: rules.actions, platformId })
        const result = requiredActionsUtil.checkRequiredActionsExistInFlowVersion({
            requiredActions: { mode: toMode({ mode: rules.mode }), actions: rules.actions },
            flowVersion,
            actionExists,
        })
        return result.passed ? null : result
    },
})

function toMode({ mode }: { mode: 'any' | 'all' }): RequiredActionsMode {
    return mode === 'all' ? RequiredActionsMode.ALL : RequiredActionsMode.ANY
}

type FindMissingParams = {
    projectId: string
    platformId: string
    flowVersion: FlowVersion
}
