import { isNil } from '@activepieces/core-utils'
import { ApFlagId } from '@activepieces/shared'
import { FlagsServiceHooks } from '../../../flags/flags.hooks'
import { platformUtils } from '../../../platform/platform.utils'
import { appearanceHelper } from '../helper/appearance-helper'

export const enterpriseFlagsHooks: FlagsServiceHooks = {
    async modify({ flags, request }) {
        const platformId = await platformUtils.getPlatformIdForRequest(request)
        if (isNil(platformId)) {
            return flags
        }
        const theme = await appearanceHelper.getTheme({ platformId, log: request.log })
        return { ...flags, [ApFlagId.THEME]: theme }
    },
}
