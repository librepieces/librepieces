import { FastifyBaseLogger } from 'fastify'
import { redisConnections } from '../../database/redis-connections'
import { PluginJob, PluginJobs } from '../sdk/server'

const registered: { pluginId: string, job: PluginJob }[] = []
const timers: NodeJS.Timeout[] = []

export const pluginJobs = {
    forPlugin({ pluginId }: { pluginId: string }): PluginJobs {
        return {
            every: (job) => {
                if (job.intervalMs < MIN_INTERVAL_MS) {
                    throw new Error(`[pluginHost] Plugin ${pluginId} job ${job.id} runs more often than every ${MIN_INTERVAL_MS} ms`)
                }
                registered.push({ pluginId, job })
            },
        }
    },

    start({ log }: { log: FastifyBaseLogger }): void {
        for (const { pluginId, job } of registered) {
            timers.push(setInterval(() => {
                tick({ pluginId, job, log }).catch((error: unknown) => log.error({ error, plugin: { id: pluginId, job: job.id } }, '[pluginHost] Plugin job failed'))
            }, job.intervalMs))
        }
    },

    stop(): void {
        for (const timer of timers.splice(0)) {
            clearInterval(timer)
        }
    },
}

async function tick({ pluginId, job, log }: { pluginId: string, job: PluginJob, log: FastifyBaseLogger }): Promise<void> {
    const redis = await redisConnections.useExisting()
    const claimed = await redis.set(`librepieces:plugin:${pluginId}:job:${job.id}`, '1', 'PX', Math.max(job.intervalMs - CLAIM_MARGIN_MS, MIN_INTERVAL_MS / 2), 'NX')
    if (claimed !== 'OK') {
        return
    }
    log.debug({ plugin: { id: pluginId, job: job.id } }, '[pluginHost] Plugin job running')
    await job.handler()
}

const MIN_INTERVAL_MS = 10_000
const CLAIM_MARGIN_MS = 1_000
