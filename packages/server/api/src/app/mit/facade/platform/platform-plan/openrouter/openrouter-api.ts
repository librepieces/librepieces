import { FeatureNotAvailableError } from '../../../../ports'

// Managed AI keys minted on OpenRouter for the hosted plan are not part of the MIT fork.
// Platforms bring their own provider keys instead.
export const openRouterApi = {
    async createKey(_params: { name: string, external: { user: string }, limit: number, limit_reset: string }): Promise<{ key: string, data: { hash: string } }> {
        throw new FeatureNotAvailableError('managed-ai-keys')
    },
    async isKeyLive(_params: { key: string }): Promise<boolean> {
        throw new FeatureNotAvailableError('managed-ai-keys')
    },
    async deleteKey(_params: { hash: string }): Promise<void> {
        throw new FeatureNotAvailableError('managed-ai-keys')
    },
}
