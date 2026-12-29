import { definePort } from './port'

/**
 * Which pieces, actions and triggers a platform or project may see.
 *
 * Community default: no policy (null), everything is visible.
 */
export type PieceVisibilityPolicy = {
    isPieceVisible(pieceName: string): boolean
    filterPieces<T extends { name: string }>(pieces: T[]): T[]
    /** Removes hidden actions/triggers from each summary. */
    filterComponents<T extends { name: string }>(pieces: T[]): T[]
    /** Removes hidden actions/triggers from one piece. */
    filterPieceComponents<T extends { name: string }>(piece: T): T
}

export type PiecesPort = {
    resolveVisibility(params: { platformId: string | undefined, projectId: string | undefined }): Promise<PieceVisibilityPolicy | null>
}

export const piecesPort = definePort<PiecesPort>('pieces', () => ({
    resolveVisibility: async () => null,
}))
