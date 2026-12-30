import { definePort } from './port'

/**
 * Resolves references to external secret stores inside connection values
 * (for example a vault path instead of the secret itself).
 *
 * Community default: values are stored inline, nothing is a reference,
 * resolution returns the value unchanged.
 */
export type CredentialsPort = {
    isReference(value: unknown): boolean
    resolveObject<T>(params: { value: T, platformId: string, projectIds?: string[], throwOnFailure?: boolean }): Promise<T>
    resolveString(params: { key: string, platformId: string, projectIds?: string[], throwOnFailure: boolean }): Promise<string>
}

export const credentialsPort = definePort<CredentialsPort>('credentials', () => ({
    isReference: () => false,
    resolveObject: async ({ value }) => value,
    resolveString: async ({ key }) => key,
}))
