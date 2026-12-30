import { isNil } from '@activepieces/core-utils'
import { PieceMetadataModel, PieceMetadataModelSummary } from '@activepieces/pieces-framework'
import { FastifyBaseLogger } from 'fastify'
import { piecesPort, PieceVisibilityRules } from '../../../ports'

export async function resolveVisibility({ platformId, projectId, log }: ResolveParams): Promise<VisibilityPolicy | null> {
    const rules = await piecesPort.get(log).resolveVisibility({ platformId, projectId })
    if (isNil(rules)) {
        return null
    }
    return buildPolicy({ rules })
}

function buildPolicy({ rules }: { rules: PieceVisibilityRules }): VisibilityPolicy {
    const visibleCounts = new Map<string, VisibleCounts>()
    const isActionVisible = (pieceName: string) => (actionName: string): boolean => rules.isActionVisible({ pieceName, actionName })
    const isTriggerVisible = (pieceName: string) => (triggerName: string): boolean => rules.isTriggerVisible({ pieceName, triggerName })
    return {
        isPieceVisible: (pieceName) => rules.isPieceVisible({ pieceName }),
        filterPieces: (pieces) => {
            const visible = pieces.filter((piece) => rules.isPieceVisible({ pieceName: piece.name }))
            for (const piece of visible) {
                const actions = 'actions' in piece ? countVisible({ components: piece.actions, isVisible: isActionVisible(piece.name) }) : null
                const triggers = 'triggers' in piece ? countVisible({ components: piece.triggers, isVisible: isTriggerVisible(piece.name) }) : null
                visibleCounts.set(piece.name, { actions, triggers })
            }
            return visible
        },
        filterComponents: (summaries) => summaries.map((summary) => {
            const counts = visibleCounts.get(summary.name)
            return {
                ...summary,
                actions: counts?.actions ?? summary.actions,
                triggers: counts?.triggers ?? summary.triggers,
                suggestedActions: summary.suggestedActions?.filter((action) => isActionVisible(summary.name)(action.name)),
                suggestedTriggers: summary.suggestedTriggers?.filter((trigger) => isTriggerVisible(summary.name)(trigger.name)),
            }
        }),
        filterPieceComponents: (piece) => ({
            ...piece,
            actions: pickVisible({ components: piece.actions, isVisible: isActionVisible(piece.name) }),
            triggers: pickVisible({ components: piece.triggers, isVisible: isTriggerVisible(piece.name) }),
        }),
    }
}

function countVisible({ components, isVisible }: { components: unknown, isVisible: (name: string) => boolean }): number | null {
    if (typeof components !== 'object' || isNil(components)) {
        return null
    }
    return Object.keys(components).filter(isVisible).length
}

function pickVisible<V>({ components, isVisible }: { components: Record<string, V>, isVisible: (name: string) => boolean }): Record<string, V> {
    return Object.fromEntries(Object.entries(components).filter(([name]) => isVisible(name)))
}

export type VisibilityPolicy = {
    isPieceVisible(pieceName: string): boolean
    filterPieces<T extends { name: string }>(pieces: T[]): T[]
    filterComponents(summaries: PieceMetadataModelSummary[]): PieceMetadataModelSummary[]
    filterPieceComponents(piece: PieceMetadataModel): PieceMetadataModel
}

type VisibleCounts = {
    actions: number | null
    triggers: number | null
}

type ResolveParams = {
    platformId: string | undefined
    projectId: string | undefined
    log: FastifyBaseLogger
}
