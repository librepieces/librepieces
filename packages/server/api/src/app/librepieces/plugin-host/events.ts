import { ApplicationEvent, isNil } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { applicationEvents } from '../../helper/application-events'
import { system } from '../../helper/system/system'
import { projectHooks } from '../../project/project-hooks'
import { projectService } from '../../project/project-service'
import { projectEnterpriseHooks } from '../facade/projects/ee-project-hooks'
import { lifecyclePort } from '../ports/lifecycle.port'
import { ApplicationEventRecord, HostEvents, PluginEvents } from '../sdk/server'

const handlers: HandlerRegistry = {
    'flow-run.failed': [],
    'platform.deletion-requested': [],
    'application-event': [],
    'project-resource.deleted': [],
    'project.created': [],
}

export const pluginEvents = {
    forPlugin({ pluginId }: { pluginId: string }): PluginEvents {
        return {
            on: (event, handler) => {
                const current: HandlerRegistry[typeof event] = handlers[event]
                current.push({ pluginId, handler })
            },
        }
    },

    install(): void {
        lifecyclePort.on('flow-run.failed', async (payload, log) => {
            const project = await projectService(log).getOne(payload.projectId)
            if (isNil(project)) {
                return
            }
            await dispatch({
                event: 'flow-run.failed',
                payload: {
                    platformId: project.platformId,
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
                },
                log,
            })
        }, 'librepieces-plugins')
        lifecyclePort.on('platform.deletion-requested', async (payload, log) => dispatch({ event: 'platform.deletion-requested', payload: { platformId: payload.platformId }, log }), 'librepieces-plugins')
        lifecyclePort.on('project-resource.deleted', async (payload, log) => dispatch({
            event: 'project-resource.deleted',
            payload: {
                kind: payload.type.includes('TABLE') ? 'table' : 'flow',
                externalId: payload.externalId,
                userId: payload.userId,
                projectId: payload.projectId,
                platformId: payload.platformId,
            },
            log,
        }), 'librepieces-plugins')
        const log = system.globalLogger()
        applicationEvents(log).registerListeners(log, {
            userEvent: (listenerLog) => (event) => runDetached({ event: 'application-event', payload: toRecord({ event }), log: listenerLog }),
            workerEvent: (listenerLog) => (_projectId, event) => runDetached({ event: 'application-event', payload: toRecord({ event }), log: listenerLog }),
        })
        projectHooks.set((hookLog) => ({
            postCreate: async (project, context) => {
                await projectEnterpriseHooks(hookLog).postCreate(project, context)
                await dispatch({
                    event: 'project.created',
                    payload: {
                        projectId: project.id,
                        platformId: project.platformId,
                        ownerId: project.ownerId,
                        type: project.type,
                        alertReceiverEmail: context?.alertReceiverEmail ?? null,
                    },
                    log: hookLog,
                })
            },
        }))
    },
}

function runDetached<E extends keyof HostEvents>({ event, payload, log }: DispatchParams<E>): void {
    dispatch({ event, payload, log }).catch((error: unknown) => log.error({ error, plugin: { event } }, '[pluginHost] Event dispatch failed'))
}

async function dispatch<E extends keyof HostEvents>({ event, payload, log }: DispatchParams<E>): Promise<void> {
    const registered: HandlerRegistry[E] = handlers[event]
    for (const { pluginId, handler } of registered) {
        try {
            await handler(payload)
        }
        catch (error) {
            log.error({ error, plugin: { id: pluginId, event } }, '[pluginHost] Plugin event handler failed')
        }
    }
}

function toRecord({ event }: { event: ApplicationEvent }): ApplicationEventRecord {
    return {
        id: event.id,
        created: event.created,
        action: event.action,
        platformId: event.platformId,
        projectId: event.projectId ?? null,
        projectDisplayName: event.projectDisplayName ?? null,
        userId: event.userId ?? null,
        userEmail: event.userEmail ?? null,
        ip: event.ip ?? null,
        data: { ...event.data },
    }
}

type HandlerRegistry = { [E in keyof HostEvents]: { pluginId: string, handler: (payload: HostEvents[E]) => Promise<void> }[] }

type DispatchParams<E extends keyof HostEvents> = {
    event: E
    payload: HostEvents[E]
    log: FastifyBaseLogger
}
