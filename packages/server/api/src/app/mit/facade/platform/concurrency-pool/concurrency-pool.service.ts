import { FastifyBaseLogger } from 'fastify'
import { concurrencyPort } from '../../../ports'

export const concurrencyPoolService = (log: FastifyBaseLogger) => ({
    getPoolLimit: (poolId: string): Promise<number | null> => concurrencyPort.get(log).getPoolLimit({ poolId }),
    getProjectPoolId: (projectId: string): Promise<string | null> => concurrencyPort.get(log).getProjectPoolId({ projectId }),
})
