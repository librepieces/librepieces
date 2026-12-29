import { FlowPiecesUpgradedEvent } from '@activepieces/shared'
import { definePort } from './port'

/**
 * Read access to the audit trail for the core features that need history.
 * Recording audit events is done by listening to the core's application events,
 * so it needs no method here.
 *
 * Community default: no audit trail, so no history (reverting a piece upgrade
 * reports "nothing to revert").
 */
export type FlowPiecesUpgrade = FlowPiecesUpgradedEvent['data']

export type AuditPort = {
    /** Upgrades applied to the flow, newest first. */
    listFlowPieceUpgrades(params: { platformId: string, projectId: string, flowId: string }): Promise<FlowPiecesUpgrade[]>
}

export const auditPort = definePort<AuditPort>('audit', () => ({
    listFlowPieceUpgrades: async () => [],
}))
