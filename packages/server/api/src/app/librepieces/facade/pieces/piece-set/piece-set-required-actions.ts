import { FlowVersion } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { FlowPublishHooks } from '../../../../flows/flow/flow-publish-hooks'

// Piece sets with required actions are not part of LibrePieces: nothing is ever missing.
export const pieceSetRequiredActions = (_log: FastifyBaseLogger) => ({
    findMissing: async (_params: { projectId: string, platformId: string, flowVersion: FlowVersion }): ReturnType<FlowPublishHooks['findMissingRequiredActions']> => null,
})
