import { flowPublishHooks } from '../../flows/flow/flow-publish-hooks'
import { assertAgentsResolveInProject } from '../facade/agent/agent-service'
import { pieceSetRequiredActions } from '../facade/pieces/piece-set/piece-set-required-actions'

export const pluginHooks = {
    install(): void {
        flowPublishHooks.set((log) => ({
            assertReferencesResolve: assertAgentsResolveInProject,
            findMissingRequiredActions: (params) => pieceSetRequiredActions(log).findMissing(params),
        }))
    },
}
