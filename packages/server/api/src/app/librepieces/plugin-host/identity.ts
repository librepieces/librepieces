import { communityApiKeys } from '../ports/defaults/community-api-keys'
import { IdentityExtensionPoint } from '../sdk/server'

export const pluginIdentity = {
    forPlugin(): IdentityExtensionPoint {
        return {
            generateApiKey: () => {
                const generated = communityApiKeys.generateApiKey()
                return { value: generated.secret, hashedValue: generated.secretHashed, truncatedValue: generated.secretTruncated }
            },
            hashApiKey: ({ value }) => communityApiKeys.hashApiKey(value),
        }
    },
}
