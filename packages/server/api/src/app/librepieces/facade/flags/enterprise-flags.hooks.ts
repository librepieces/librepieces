import { isNil } from '@activepieces/core-utils'
import { ApFlagId } from '@activepieces/shared'
import { FlagsServiceHooks } from '../../../flags/flags.hooks'
import { platformUtils } from '../../../platform/platform.utils'
import { planPort } from '../../ports'
import { appearanceHelper } from '../helper/appearance-helper'

export const enterpriseFlagsHooks: FlagsServiceHooks = {
    async modify({ flags, request }) {
        const withoutUpstreamLinks = {
            ...flags,
            [ApFlagId.PRIVACY_POLICY_URL]: null,
            [ApFlagId.TERMS_OF_SERVICE_URL]: null,
            [ApFlagId.SHOW_COMMUNITY]: false,
        }
        const platformId = await platformUtils.getPlatformIdForRequest(request)
        if (isNil(platformId)) {
            return withoutUpstreamLinks
        }
        const plan = await planPort.get(request.log).getPlan({ platformId })
        const privatePiecesEnabled = flags[ApFlagId.PRIVATE_PIECES_ENABLED] === true || (plan.managePiecesEnabled && plan.customPiecesEnabled)
        const theme = await appearanceHelper.getTheme({ platformId, log: request.log })
        return {
            ...withoutUpstreamLinks,
            [ApFlagId.THEME]: theme,
            [ApFlagId.PRIVATE_PIECES_ENABLED]: privatePiecesEnabled,
        }
    },
}
