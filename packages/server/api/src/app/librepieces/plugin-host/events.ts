import { apId, ApplicationEvent, isNil } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { applicationEvents, MetaInformation } from '../../helper/application-events'
import { system } from '../../helper/system/system'
import { AppSystemProp } from '../../helper/system/system-props'
import { projectHooks } from '../../project/project-hooks'
import { projectService } from '../../project/project-service'
import { projectEnterpriseHooks } from '../facade/projects/ee-project-hooks'
import { lifecyclePort } from '../ports/lifecycle.port'
import { ApplicationEventActor, ApplicationEventRecord, HostEvents, PluginApplicationEvent, PluginEvents, PluginRequest } from '../sdk/server'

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
            emitApplicationEvent: (event) => emitApplicationEvent({ pluginId, event }),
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

function emitApplicationEvent({ pluginId, event }: { pluginId: string, event: PluginApplicationEvent }): void {
    const log = system.globalLogger()
    const meta = metaOf({ actor: event.actor })
    if (isNil(meta)) {
        log.warn({ plugin: { id: pluginId, action: event.action } }, '[pluginHost] Application event without a principal was dropped')
        return
    }
    const now = new Date().toISOString()
    const parsed = ApplicationEvent.safeParse({ id: apId(), created: now, updated: now, platformId: meta.platformId, action: event.action, data: event.data })
    if (!parsed.success) {
        log.error({ plugin: { id: pluginId, action: event.action }, issues: parsed.error.issues }, '[pluginHost] Application event does not match its schema')
        return
    }
    const { action, data } = parsed.data
    applicationEvents(log).sendUserEvent(meta, { action, data })
}

function metaOf({ actor }: { actor: ApplicationEventActor }): MetaInformation | null {
    if ('platformId' in actor) {
        return {
            platformId: actor.platformId,
            userId: actor.userId ?? null,
            ...(isNil(actor.projectId) ? {} : { projectId: actor.projectId }),
            ...(isNil(actor.request) ? {} : { ip: clientIp({ request: actor.request }) }),
        }
    }
    const principal = actor.request.principal
    if (isNil(principal)) {
        return null
    }
    return {
        platformId: principal.platformId,
        userId: principal.userId,
        ...(isNil(principal.projectId) ? {} : { projectId: principal.projectId }),
        ip: clientIp({ request: actor.request }),
    }
}

function clientIp({ request }: { request: PluginRequest }): string {
    const header = system.get(AppSystemProp.CLIENT_REAL_IP_HEADER)
    if (isNil(header)) {
        return request.ip
    }
    return request.headers[header.toLowerCase()] ?? request.ip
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
