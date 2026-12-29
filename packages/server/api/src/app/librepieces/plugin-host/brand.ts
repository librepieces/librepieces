import { FastifyBaseLogger } from 'fastify'
import { domainHelper } from '../../helper/domain-helper'
import { networkUtils } from '../../helper/network-utils'
import { resumePageHooks } from '../../waitpoints/resume-page-hooks'
import { embedSubdomainService } from '../facade/embed-subdomain/embed-subdomain.service'
import { appearanceHelper } from '../facade/helper/appearance-helper'
import { MailBrand } from '../sdk/server'

export const pluginBrand = {
    install(): void {
        resumePageHooks.set((log) => ({
            getTheme: (params) => appearanceHelper.getTheme({ ...params, log }),
            getPublicApiBaseUrl: (params) => embedSubdomainService(log).getPublicApiBaseUrl(params),
        }))
    },

    async forMail({ platformId, log }: { platformId: string | null, log: FastifyBaseLogger }): Promise<MailBrand> {
        const theme = await appearanceHelper.getTheme({ platformId, log })
        return {
            name: theme.websiteName,
            primaryColor: theme.colors.primary.default,
            logoUrl: absolute({ url: theme.logos.fullLogoUrl }),
            iconUrl: absolute({ url: theme.logos.logoIconUrl }),
        }
    },
}

function absolute({ url }: { url: string }): string {
    if (/^https?:\/\//.test(url)) {
        return url
    }
    return networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), url)
}
