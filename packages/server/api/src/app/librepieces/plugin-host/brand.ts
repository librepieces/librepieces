import { FastifyBaseLogger } from 'fastify'
import { domainHelper } from '../../helper/domain-helper'
import { networkUtils } from '../../helper/network-utils'
import { resumePageHooks } from '../../waitpoints/resume-page-hooks'
import { embedSubdomainService } from '../facade/embed-subdomain/embed-subdomain.service'
import { appearanceHelper } from '../facade/helper/appearance-helper'
import { brandLogos } from '../facade/helper/brand-logos'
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
            logoUrl: brandLogos.isDefault({ kind: 'fullLogoUrl', url: theme.logos.fullLogoUrl }) ? null : absolute({ url: theme.logos.fullLogoUrl }),
            iconUrl: absolute({ url: brandLogos.isDefault({ kind: 'logoIconUrl', url: theme.logos.logoIconUrl }) ? DEFAULT_MAIL_ICON_PATH : theme.logos.logoIconUrl }),
        }
    },
}

function absolute({ url }: { url: string }): string {
    if (/^https?:\/\//.test(url)) {
        return url
    }
    return networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), url)
}

const DEFAULT_MAIL_ICON_PATH = '/logo-192.png'
