import { redisConnections } from '../../database/redis-connections'
import { PluginCache } from '../sdk/server'

export const pluginCache = {
    forPlugin({ pluginId }: { pluginId: string }): PluginCache {
        const prefix = `librepieces:plugin:${pluginId}:cache:`
        return {
            get: async ({ key }) => (await redisConnections.useExisting()).get(`${prefix}${key}`),
            set: async ({ key, value, ttlSeconds }) => {
                await (await redisConnections.useExisting()).set(`${prefix}${key}`, value, 'EX', Math.max(1, Math.floor(ttlSeconds)))
            },
            delete: async ({ key }) => {
                await (await redisConnections.useExisting()).del(`${prefix}${key}`)
            },
            deletePrefix: async ({ prefix: keyPrefix }) => {
                const redis = await redisConnections.useExisting()
                let cursor = '0'
                do {
                    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}${keyPrefix}*`, 'COUNT', 200)
                    cursor = next
                    if (keys.length > 0) {
                        await redis.del(...keys)
                    }
                } while (cursor !== '0')
            },
        }
    },
}
