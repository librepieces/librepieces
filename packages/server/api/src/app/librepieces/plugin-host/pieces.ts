import { isNil } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { piecesPort } from '../ports/pieces.port'
import { PiecesExtensionPoint, PieceVisibility, RequiredActionsPolicy } from '../sdk/server'

const state: ProvidedResolvers = { visibility: null, requiredActions: null }

export const pluginPieces = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): PiecesExtensionPoint {
        return {
            provideVisibility: (resolver) => {
                warnIfReplaced({ current: state.visibility, pluginId, what: 'visibility', log })
                state.visibility = { pluginId, resolve: resolver }
                install()
            },
            provideRequiredActions: (resolver) => {
                warnIfReplaced({ current: state.requiredActions, pluginId, what: 'required actions', log })
                state.requiredActions = { pluginId, resolve: resolver }
                install()
            },
        }
    },
}

function install(): void {
    piecesPort.provide(() => ({
        resolveVisibility: async ({ platformId, projectId }) => {
            if (isNil(state.visibility) || isNil(platformId)) {
                return null
            }
            const visibility = await state.visibility.resolve({ platformId, projectId: projectId ?? null })
            if (isNil(visibility)) {
                return null
            }
            return {
                isPieceVisible: (params) => visibility.isPieceVisible(params),
                isActionVisible: (params) => visibility.isActionVisible(params),
                isTriggerVisible: (params) => visibility.isTriggerVisible(params),
            }
        },
        resolveRequiredActions: async ({ platformId, projectId }) => {
            if (isNil(state.requiredActions)) {
                return null
            }
            const policy = await state.requiredActions.resolve({ platformId, projectId })
            if (isNil(policy) || Object.values(policy.actions).every((actions) => actions.length === 0)) {
                return null
            }
            return { mode: policy.mode, actions: policy.actions }
        },
    }), 'librepieces-plugins')
}

function warnIfReplaced({ current, pluginId, what, log }: { current: { pluginId: string } | null, pluginId: string, what: string, log: FastifyBaseLogger }): void {
    if (!isNil(current) && current.pluginId !== pluginId) {
        log.warn({ plugin: { id: pluginId, replaces: current.pluginId } }, `[pluginHost] Plugin replaces the piece ${what} provider`)
    }
}

type ProvidedResolvers = {
    visibility: { pluginId: string, resolve: (params: { platformId: string | null, projectId: string | null }) => Promise<PieceVisibility | null> } | null
    requiredActions: { pluginId: string, resolve: (params: { platformId: string, projectId: string }) => Promise<RequiredActionsPolicy | null> } | null
}
