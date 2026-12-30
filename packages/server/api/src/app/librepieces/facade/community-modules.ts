import { ApEdition } from '@activepieces/shared'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { aiToolConfigModule } from '../../ai/ai-tool-config.module'
import { aiUsageModule } from '../../ai/usage/ai-usage.module'
import { system } from '../../helper/system/system'
import { pluginPlan } from '../plugin-host/plan'
import { localAiUsage } from './ai-usage/local-ai-usage'
import { personalProjectsModule } from './projects/personal-projects/personal-projects.module'

export const communityModules: FastifyPluginAsyncZod = async (app) => {
    if (system.getEdition() !== ApEdition.COMMUNITY) {
        return
    }
    if (pluginPlan.isGranted({ feature: 'agentsEnabled' }) || pluginPlan.isGranted({ feature: 'chatEnabled' })) {
        await app.register(aiToolConfigModule)
    }
    await app.register(personalProjectsModule)
    await app.register(aiUsageModule)
    await localAiUsage.setup(app.log)
}
