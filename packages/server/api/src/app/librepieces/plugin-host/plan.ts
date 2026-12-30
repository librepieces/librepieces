import { PlatformPlan } from '@activepieces/shared'
import { communityPlan } from '../ports/defaults/community-plan'
import { planPort } from '../ports/plan.port'
import { PlanExtensionPoint, PlanFeature, PlanLimit, PlanLimitCheck } from '../sdk/server'

const features = new Set<PlanFeature>()
const limits = new Map<PlanLimit, { value: number | null, pluginId: string }>()
const checks: { pluginId: string, check: PlanLimitCheck }[] = []

export const pluginPlan = {
    isGranted({ feature }: { feature: PlanFeature }): boolean {
        return features.has(feature)
    },

    forPlugin({ pluginId }: { pluginId: string }): PlanExtensionPoint {
        return {
            grant: ({ features: granted }) => {
                for (const feature of granted) {
                    features.add(feature)
                }
                install()
            },
            setLimits: ({ limits: values }) => {
                for (const [name, value] of Object.entries(values)) {
                    const limit = PLAN_LIMITS.find((candidate) => candidate === name)
                    if (limit === undefined || value === undefined) {
                        continue
                    }
                    const owner = limits.get(limit)
                    if (owner !== undefined && owner.pluginId !== pluginId) {
                        throw new Error(`[pluginHost] Plan limit ${limit} is already set by plugin ${owner.pluginId}`)
                    }
                    limits.set(limit, { value, pluginId })
                }
                install()
            },
            checkLimit: (check) => {
                checks.push({ pluginId, check })
                install()
            },
        }
    },
}

function install(): void {
    planPort.provide((log) => {
        const base = communityPlan()
        const overlay = (plan: PlatformPlan): PlatformPlan => ({
            ...plan,
            ...Object.fromEntries([...features].map((feature) => [feature, true])),
            ...Object.fromEntries([...limits].map(([name, { value }]) => [name, value])),
        })
        return {
            ...base,
            getPlan: async (params) => overlay(await base.getPlan(params)),
            onPlatformCreated: async (params) => overlay(await base.onPlatformCreated(params)),
            assertWithinLimit: async (params) => {
                await base.assertWithinLimit(params)
                for (const { check, pluginId } of checks) {
                    log.debug({ plugin: { id: pluginId }, plan: { metric: params.metric } }, '[pluginHost] Plugin plan limit check')
                    await check({ platformId: params.platformId, projectId: params.projectId ?? null, metric: params.metric, additional: params.additional ?? 1 })
                }
            },
        }
    }, 'librepieces-plugins')
}

const PLAN_LIMITS: PlanLimit[] = ['billedTeamProjectsLimit', 'usersLimit', 'activeFlowsLimit', 'projectsLimit']
