import { FastifyBaseLogger } from 'fastify'
import { piecesPort, PieceVisibilityPolicy } from '../../../ports'

export type VisibilityPolicy = PieceVisibilityPolicy

export async function resolveVisibility({ platformId, projectId, log }: ResolveParams): Promise<VisibilityPolicy | null> {
    return piecesPort.get(log).resolveVisibility({ platformId, projectId })
}

type ResolveParams = {
    platformId: string | undefined
    projectId: string | undefined
    log: FastifyBaseLogger
}
