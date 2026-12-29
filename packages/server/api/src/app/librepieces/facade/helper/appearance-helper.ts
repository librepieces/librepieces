import { isNil } from '@activepieces/core-utils'
import { FastifyBaseLogger } from 'fastify'
import { defaultTheme, generateTheme } from '../../../flags/theme'
import { platformService } from '../../../platform/platform.service'
import { ResumePageTheme } from '../../../waitpoints/resume-page-hooks'
import { planPort } from '../../ports'
import { brandLogos } from './brand-logos'

export const appearanceHelper = {
    async getTheme({ platformId, log }: { platformId: string | null, log: FastifyBaseLogger }): Promise<ResumePageTheme> {
        const platform = isNil(platformId)
            ? await platformService(log).getOldestPlatform()
            : await platformService(log).getOne(platformId)
        if (isNil(platform)) {
            return defaultTheme
        }
        const plan = await planPort.get(log).getPlan({ platformId: platform.id })
        if (!plan.customAppearanceEnabled) {
            return defaultTheme
        }
        return generateTheme({
            primaryColor: platform.primaryColor,
            fullLogoUrl: brandLogos.normalize({ kind: 'fullLogoUrl', url: platform.fullLogoUrl }),
            favIconUrl: brandLogos.normalize({ kind: 'favIconUrl', url: platform.favIconUrl }),
            logoIconUrl: brandLogos.normalize({ kind: 'logoIconUrl', url: platform.logoIconUrl }),
            websiteName: platform.name,
            themeColors: platform.themeColors ?? undefined,
        })
    },
}
