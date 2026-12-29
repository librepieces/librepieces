import { definePort } from './port'

export const piecesPort = definePort<PiecesPort>('pieces', () => ({
    resolveVisibility: async () => null,
    resolveRequiredActions: async () => null,
}))

export type PieceVisibilityRules = {
    isPieceVisible(params: { pieceName: string }): boolean
    isActionVisible(params: { pieceName: string, actionName: string }): boolean
    isTriggerVisible(params: { pieceName: string, triggerName: string }): boolean
}

export type RequiredActionsRules = {
    mode: 'any' | 'all'
    actions: Record<string, string[]>
}

export type PiecesPort = {
    resolveVisibility(params: { platformId: string | undefined, projectId: string | undefined }): Promise<PieceVisibilityRules | null>
    resolveRequiredActions(params: { platformId: string, projectId: string }): Promise<RequiredActionsRules | null>
}
