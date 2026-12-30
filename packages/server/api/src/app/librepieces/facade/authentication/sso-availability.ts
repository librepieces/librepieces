import { ApEdition } from '@activepieces/shared'
import { system } from '../../../helper/system/system'
import { pluginPlan } from '../../plugin-host/plan'

export const ssoAvailability = {
    isOffered(): boolean {
        return system.getEdition() !== ApEdition.COMMUNITY || pluginPlan.isGranted({ feature: 'ssoEnabled' })
    },
}
