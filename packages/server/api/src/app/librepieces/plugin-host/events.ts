import { lifecyclePort } from '../ports/lifecycle.port'
import { HostEvents, PluginEvents } from '../sdk/server'

export const pluginEvents = {
    forPlugin({ pluginId }: { pluginId: string }): PluginEvents {
        return {
            on: (event, handler) => subscribe({ pluginId, event, handler }),
        }
    },
}

function subscribe<E extends keyof HostEvents>({ pluginId, event, handler }: SubscribeParams<E>): void {
    const subscriptions: Subscriptions = {
        'flow-run.failed': (listener) => lifecyclePort.on('flow-run.failed', async (payload) => listener({
            projectId: payload.projectId,
            flowId: payload.flowId,
            flowVersionId: payload.flowVersionId,
            flowRunId: payload.flowRunId,
            failedStep: {
                name: payload.failedStep.name,
                displayName: payload.failedStep.displayName,
                message: payload.failedStep.message ?? null,
            },
            created: payload.created,
        }), pluginId),
        'platform.deletion-requested': (listener) => lifecyclePort.on('platform.deletion-requested', async (payload) => listener({
            platformId: payload.platformId,
        }), pluginId),
    }
    subscriptions[event](handler)
}

type Subscriptions = { [E in keyof HostEvents]: (listener: (payload: HostEvents[E]) => Promise<void>) => void }

type SubscribeParams<E extends keyof HostEvents> = {
    pluginId: string
    event: E
    handler: (payload: HostEvents[E]) => Promise<void>
}
