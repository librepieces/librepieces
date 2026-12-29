import { FastifyBaseLogger } from 'fastify'
import { lifecyclePort } from '../../ports'

/** Asks listeners (plugins) to tear the platform down. Community default: nobody listens. */
export async function beginPlatformTeardown({ platformId, log }: { platformId: string, log: FastifyBaseLogger }): Promise<void> {
    await lifecyclePort.emit('platform.deletion-requested', { platformId }, log)
}

export const platformTeardownJobs = (log: FastifyBaseLogger) => ({
    async hardDeletePlatformHandler({ platformId }: { platformId: string }): Promise<void> {
        log.warn({ platform: { id: platformId } }, '[platformTeardownJobs] Hard delete of platforms is not part of the MIT fork; job ignored')
    },
})
