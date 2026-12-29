import { FlagsServiceHooks } from '../../../flags/flags.hooks'

export const enterpriseFlagsHooks: FlagsServiceHooks = {
    async modify({ flags }) {
        return flags
    },
}
