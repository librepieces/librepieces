import { DefaultProjectRole } from '@activepieces/shared'

type ExternalIdentity = {
    externalUserId: string
    externalProjectId: string
    concurrencyPoolKey?: string
    concurrencyPoolLimit?: number
}

export type ExternalPrincipal = ExternalIdentity & {
    projectRole: string
    externalFirstName: string
    externalLastName: string
    pieces?: unknown
    pieceSetKey?: string
}

export type ExternalTokenPayload = ExternalIdentity & {
    role: DefaultProjectRole
    firstName: string
    lastName: string
} & ({ pieces?: unknown } | { version: 'v4', pieceSet: string })
