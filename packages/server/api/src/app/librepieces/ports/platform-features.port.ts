import { Template } from '@activepieces/shared'
import { communityConcurrency } from './defaults/community-concurrency'
import { definePort, FeatureNotAvailableError } from './port'

/**
 * Smaller platform features that the core calls in one or two places.
 * Grouped in one port to keep the number of ports low; each member has its
 * own Community default.
 */

/** Embedding on a customer's own domain. Default: no custom embed hostnames. */
export type EmbedPort = {
    resolvePlatformIdByHostname(params: { hostname: string }): Promise<string | null>
    getPublicApiBaseUrl(params: { platformId: string }): Promise<string | null>
}

export const embedPort = definePort<EmbedPort>('embed', () => ({
    resolvePlatformIdByHostname: async () => null,
    getPublicApiBaseUrl: async () => null,
}))

/** Templates owned by a platform (TemplateType.CUSTOM). Default: not available. */
export type PlatformTemplatesPort = {
    create(params: { platformId: string, template: CustomTemplateInput }): Promise<Template>
    update(params: { id: string, template: CustomTemplateUpdate }): Promise<Template>
}

export type CustomTemplateInput = Pick<Template, 'name' | 'summary' | 'description' | 'pieces' | 'tags' | 'blogUrl' | 'metadata' | 'author' | 'categories' | 'flows'>

export type CustomTemplateUpdate = Partial<CustomTemplateInput & Pick<Template, 'status'>>

export const platformTemplatesPort = definePort<PlatformTemplatesPort>('platform-templates', () => ({
    create: async () => {
        throw new FeatureNotAvailableError('platform-templates')
    },
    update: async () => {
        throw new FeatureNotAvailableError('platform-templates')
    },
}))

/** Concurrency pools shared by several projects. Default: the pool and limit stored by the core (project.poolId, concurrency_pool), cached in Redis. */
export type ConcurrencyPort = {
    getProjectPoolId(params: { projectId: string }): Promise<string | null>
    getPoolLimit(params: { poolId: string }): Promise<number | null>
}

export const concurrencyPort = definePort<ConcurrencyPort>('concurrency', () => communityConcurrency)
