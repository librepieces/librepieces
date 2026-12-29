import { FastifyBaseLogger } from 'fastify'
import { UserHooks } from '../../../user/user-hooks'

export const userEnterpriseHooks = (_log: FastifyBaseLogger): UserHooks => ({
    async postCreate(): Promise<void> {
        return
    },
})
