import { isNil, sanitizeObjectForPostgresql, tryCatch } from '@activepieces/core-utils'
import { ConsumableFeatureId } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { AiUsageBlock } from '../../../ai/usage/ai-usage-block'
import { aiUsageRetention } from '../../../ai/usage/ai-usage-retention'
import { aiUsageRollup } from '../../../ai/usage/ai-usage-rollup'
import { transaction } from '../../../core/db/transaction'
import { distributedStore } from '../../../database/redis-connections'
import { system } from '../../../helper/system/system'
import { SystemJobName } from '../../../helper/system-jobs/common'
import { systemJobHandlers } from '../../../helper/system-jobs/job-handlers'
import { systemJobsSchedule } from '../../../helper/system-jobs/system-job'
import { billingProvider, TrackFeatureParams } from '../../../platform/billing-provider'

export const localAiUsage = {
    async setup(log: FastifyBaseLogger): Promise<void> {
        const base = billingProvider.get(system.globalLogger())
        billingProvider.set((requestLog) => ({
            ...base,
            trackFeature: async (params) => {
                await base.trackFeature(params)
                await record({ params, log: requestLog })
            },
        }))
        systemJobHandlers.registerJobHandler(SystemJobName.AI_USAGE_RETENTION, () => aiUsageRetention.run())
        await systemJobsSchedule(log).upsertJob({
            job: { name: SystemJobName.AI_USAGE_RETENTION, data: {}, jobId: SystemJobName.AI_USAGE_RETENTION },
            schedule: { type: 'repeated', cron: HOURLY_AT_TWENTY },
            customConfig: ONE_ATTEMPT,
        })
    },
}

async function record({ params, log }: { params: TrackFeatureParams, log: FastifyBaseLogger }): Promise<void> {
    const block = usageBlockOf(params)
    if (isNil(block)) {
        return
    }
    const timestampMs = Date.now()
    const { error } = await tryCatch(() => distributedStore.runOnceWithin(
        `ai-usage:local:${params.idempotencyKey}`,
        RETRY_WINDOW_SECONDS,
        () => write({ block, timestampMs }),
    ))
    if (!isNil(error)) {
        log.warn({ error, platform: { id: block.platformId } }, '[localAiUsage] Could not record the AI call on the usage page')
    }
}

function usageBlockOf(params: TrackFeatureParams): AiUsageBlock | null {
    if (params.featureId !== ConsumableFeatureId.AP_CREDITS) {
        return null
    }
    const usage = 'usage' in params.properties ? params.properties.usage : undefined
    if (isNil(usage)) {
        return null
    }
    const parsed = AiUsageBlock.safeParse(sanitizeObjectForPostgresql(usage))
    return parsed.success && parsed.data.platformId === params.platformId ? parsed.data : null
}

async function write({ block, timestampMs }: { block: AiUsageBlock, timestampMs: number }): Promise<void> {
    await transaction(async (entityManager) => {
        await entityManager.query(TRACKING_SINCE_SQL, [block.platformId])
        const newRuns: { runId: string }[] = isNil(block.runId) ? [] : await entityManager.query(NEW_RUN_SQL, [block.runId])
        await aiUsageRollup.write({
            entityManager,
            events: [{ platformId: block.platformId, timestampMs, block, firstOfRun: newRuns.length > 0 }],
        })
    })
}

const RETRY_WINDOW_SECONDS = 600
const HOURLY_AT_TWENTY = '20 * * * *'
const ONE_ATTEMPT = { attempts: 1, removeOnComplete: true, removeOnFail: true }
const TRACKING_SINCE_SQL = 'INSERT INTO "ai_usage_copy_cursor" ("platformId", "copiedUntil", "startedAt") VALUES ($1, now(), now()) ON CONFLICT DO NOTHING'
const NEW_RUN_SQL = 'INSERT INTO "ai_usage_run" ("runId") VALUES ($1) ON CONFLICT DO NOTHING RETURNING "runId"'
