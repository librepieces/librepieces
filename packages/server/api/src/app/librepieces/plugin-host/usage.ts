import { isNil, tryCatch } from '@activepieces/core-utils'
import { ConsumableFeatureId } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { system } from '../../helper/system/system'
import { billingProvider, CreditUsageSource as CoreCreditUsageSource, TrackCreditsParams, TrackFeatureParams } from '../../platform/billing-provider'
import { platformService } from '../../platform/platform.service'
import { CreditUsageEvent, CreditUsageSource, UsageExtensionPoint } from '../sdk/server'

const recorders: Recorder[] = []

export const pluginUsage = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): UsageExtensionPoint {
        return {
            onCredits: (handler) => {
                const owner = recorders[0]
                if (!isNil(owner)) {
                    throw new Error(`[pluginHost] Credit usage is already recorded by plugin ${owner.pluginId}`)
                }
                recorders.push({ pluginId, handler })
                install()
            },
            platformPlan: async ({ platformId }) => {
                const platform = await platformService(log).getOneWithPlanOrThrow(platformId)
                return platform.plan
            },
        }
    },
}

function install(): void {
    const base = billingProvider.get(system.globalLogger())
    billingProvider.set((log) => ({
        ...base,
        trackFeature: async (params) => {
            await base.trackFeature(params)
            await record({ params, log })
        },
    }))
}

async function record({ params, log }: { params: TrackFeatureParams, log: FastifyBaseLogger }): Promise<void> {
    const recorder = recorders[0]
    if (isNil(recorder) || params.featureId !== ConsumableFeatureId.AP_CREDITS || params.value <= 0) {
        return
    }
    const event: CreditUsageEvent = {
        platformId: params.platformId,
        projectId: projectIdOf({ params }),
        source: SOURCES[params.source],
        credits: params.value,
        idempotencyKey: params.idempotencyKey,
        occurredAt: new Date().toISOString(),
    }
    const { error } = await tryCatch(() => recorder.handler(event))
    if (!isNil(error)) {
        log.warn({ error, plugin: { id: recorder.pluginId }, platform: { id: params.platformId } }, '[pluginHost] Plugin could not record credit usage')
    }
}

function projectIdOf({ params }: { params: TrackCreditsParams }): string | null {
    switch (params.source) {
        case CoreCreditUsageSource.AI_USAGE:
            return params.properties.usage.projectId
        case CoreCreditUsageSource.MCP:
            return params.properties.projectId
        case CoreCreditUsageSource.FLOW_RUN:
        case CoreCreditUsageSource.AI:
        case CoreCreditUsageSource.CHAT:
        case CoreCreditUsageSource.AGENT_DRAFT:
            return params.properties.projectId
    }
}

const SOURCES: Record<CoreCreditUsageSource, CreditUsageSource> = {
    [CoreCreditUsageSource.FLOW_RUN]: 'flow_run',
    [CoreCreditUsageSource.AI]: 'ai',
    [CoreCreditUsageSource.CHAT]: 'chat',
    [CoreCreditUsageSource.AGENT_DRAFT]: 'agent_draft',
    [CoreCreditUsageSource.MCP]: 'mcp',
    [CoreCreditUsageSource.AI_USAGE]: 'ai_usage',
}

type Recorder = {
    pluginId: string
    handler: (event: CreditUsageEvent) => Promise<void>
}
