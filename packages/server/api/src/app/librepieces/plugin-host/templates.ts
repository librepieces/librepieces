import { ActivepiecesError, ErrorCode, isNil } from '@activepieces/core-utils'
import { Template, TemplateStatus } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { CustomTemplateInput, CustomTemplateUpdate, platformTemplatesPort } from '../ports/platform-features.port'
import { PlatformTemplateInput, PlatformTemplateRecord, PlatformTemplateStatus, PlatformTemplateStore, PlatformTemplateUpdate, TemplatesExtensionPoint } from '../sdk/server'

export const pluginTemplates = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): TemplatesExtensionPoint {
        return {
            provide: (store) => provide({ pluginId, store, log }),
        }
    },
}

function provide({ pluginId, store, log }: { pluginId: string, store: PlatformTemplateStore, log: FastifyBaseLogger }): void {
    if (!isNil(platformTemplatesPort.providedBy) && platformTemplatesPort.providedBy !== pluginId) {
        log.warn({ plugin: { id: pluginId, replaces: platformTemplatesPort.providedBy } }, '[pluginHost] Platform templates provider replaced')
    }
    platformTemplatesPort.provide(() => ({
        create: async ({ platformId, template }) => {
            const record = await store.create({ platformId, template: toStoreInput(template) })
            return toTemplate({ record, pluginId, expectedPlatformId: platformId })
        },
        update: async ({ id, template }) => {
            const record = await store.update({ id, template: toStoreUpdate(template) })
            if (isNil(record)) {
                throw new ActivepiecesError({
                    code: ErrorCode.ENTITY_NOT_FOUND,
                    params: { entityType: 'template', entityId: id, message: `Template ${id} not found` },
                })
            }
            return toTemplate({ record, pluginId, expectedPlatformId: null })
        },
    }), pluginId)
}

function toStoreInput(template: CustomTemplateInput): PlatformTemplateInput {
    return {
        name: template.name,
        summary: template.summary,
        description: template.description,
        tags: template.tags,
        blogUrl: template.blogUrl ?? null,
        metadata: template.metadata ?? null,
        author: template.author,
        categories: template.categories,
        pieces: template.pieces,
        flows: template.flows ?? [],
    }
}

function toStoreUpdate(template: CustomTemplateUpdate): PlatformTemplateUpdate {
    const { status, ...rest } = template
    return {
        ...rest,
        status: isNil(status) ? undefined : toStoreStatus(status),
    }
}

function toStoreStatus(status: TemplateStatus): PlatformTemplateStatus {
    switch (status) {
        case TemplateStatus.PUBLISHED:
            return 'PUBLISHED'
        case TemplateStatus.ARCHIVED:
            return 'ARCHIVED'
    }
}

function toTemplate({ record, pluginId, expectedPlatformId }: { record: PlatformTemplateRecord, pluginId: string, expectedPlatformId: string | null }): Template {
    const parsed = Template.safeParse({ ...record, tables: record.tables ?? undefined })
    if (!parsed.success) {
        throw new Error(`[pluginHost] Plugin ${pluginId} returned an invalid template: ${parsed.error.message}`)
    }
    if (!isNil(expectedPlatformId) && parsed.data.platformId !== expectedPlatformId) {
        throw new Error(`[pluginHost] Plugin ${pluginId} returned a template of another platform`)
    }
    return parsed.data
}
