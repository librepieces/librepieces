import { PieceSet, UpdatePieceSetRequestBody } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { repoFactory } from '../../../../core/db/repo-factory'
import { FeatureNotAvailableError } from '../../../ports'
import { PieceSetEntity } from './piece-set.entity'

// Table created by the MIT migrations (projects reference it); entity generated from that schema.
export const pieceSetRepo = repoFactory(PieceSetEntity)

export const pieceSetService = (_log: FastifyBaseLogger) => ({
    nextConfigOrThrow(_params: { current: PieceSet['config'], request: UpdatePieceSetRequestBody }): PieceSet['config'] {
        throw new FeatureNotAvailableError('piece-sets')
    },
})
