import { FailedStep, GitPushOperationType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'

/**
 * Things that happened in the core and that features may react to
 * (git sync, alerts, platform teardown…).
 *
 * Unlike the other ports, several plugins may listen to the same event.
 * Community default: nobody listens. Listeners run in registration order;
 * a listener that throws is logged and does not stop the others.
 */
export type LifecycleEvents = {
    /** A flow or table that may be mirrored in a git repo was deleted. */
    'project-resource.deleted': { type: GitPushOperationType, externalId: string, userId: string, projectId: string, platformId: string }
    /** A production run ended in failure on a step. */
    'flow-run.failed': { projectId: string, flowId: string, flowVersionId: string, flowRunId: string, failedStep: FailedStep, created: string }
    /** A platform owner asked for the platform to be deleted. */
    'platform.deletion-requested': { platformId: string }
}

export type LifecycleListener<E extends keyof LifecycleEvents> = (payload: LifecycleEvents[E], log: FastifyBaseLogger) => Promise<void>

const listeners: ListenerRegistry = {
    'project-resource.deleted': [],
    'flow-run.failed': [],
    'platform.deletion-requested': [],
}

export const lifecyclePort = {
    on<E extends keyof LifecycleEvents>(event: E, listener: LifecycleListener<E>, source: string): void {
        const current: ListenerRegistry[E] = listeners[event]
        current.push({ listener, source })
    },
    async emit<E extends keyof LifecycleEvents>(event: E, payload: LifecycleEvents[E], log: FastifyBaseLogger): Promise<void> {
        for (const { listener, source } of listeners[event]) {
            try {
                await listener(payload, log)
            }
            catch (error) {
                log.error({ error, lifecycle: { event, source } }, '[lifecyclePort] Listener failed')
            }
        }
    },
    reset(): void {
        listeners['project-resource.deleted'] = []
        listeners['flow-run.failed'] = []
        listeners['platform.deletion-requested'] = []
    },
}

type ListenerRegistry = { [E in keyof LifecycleEvents]: { listener: LifecycleListener<E>, source: string }[] }
