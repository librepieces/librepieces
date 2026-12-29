import { ActivepiecesError, ErrorCode } from '@activepieces/core-utils'
import { PieceSet, pieceSetConfigUtil, requiredActionsUtil, UpdatePieceSetRequestBody } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { repoFactory } from '../../../../core/db/repo-factory'
import { PieceSetEntity } from './piece-set.entity'

export const pieceSetRepo = repoFactory(PieceSetEntity)

export const pieceSetService = (_log: FastifyBaseLogger) => ({
    nextConfigOrThrow({ current, request }: { current: PieceSet['config'], request: UpdatePieceSetRequestBody }): PieceSet['config'] {
        const next = pieceSetConfigUtil.applyUpdate({ current, request })
        const excluded = requiredActionsUtil.findExcludedRequiredActions({ config: next, requiredActions: request.requiredActions?.actions ?? {} })
        if (Object.keys(excluded).length > 0) {
            throw new ActivepiecesError({
                code: ErrorCode.VALIDATION,
                params: { message: requiredActionsUtil.buildExcludedRequiredActionsErrorMessage(excluded) },
            })
        }
        return next
    },
})
