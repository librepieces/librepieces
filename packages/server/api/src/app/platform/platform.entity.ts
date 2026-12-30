import { Platform, User } from '@activepieces/shared'
import { EntitySchema } from 'typeorm'
import {
    ApIdSchema,
    BaseColumnSchemaPart,
} from '../database/database-common'
import { brandLogos } from '../librepieces/facade/helper/brand-logos'

type PlatformSchema = Platform & {
    owner: User
}

export const PlatformEntity = new EntitySchema<PlatformSchema>({
    name: 'platform',
    columns: {
        ...BaseColumnSchemaPart,
        ownerId: {
            ...ApIdSchema,
            nullable: false,
        },
        name: {
            type: String,
            nullable: false,
        },
        primaryColor: {
            type: String,
            nullable: false,
        },
        themeColors: {
            type: 'jsonb',
            nullable: true,
        },
        logoIconUrl: {
            type: String,
            nullable: false,
            transformer: brandLogos.columnTransformer('logoIconUrl'),
        },
        fullLogoUrl: {
            type: String,
            nullable: false,
            transformer: brandLogos.columnTransformer('fullLogoUrl'),
        },
        favIconUrl: {
            type: String,
            nullable: false,
            transformer: brandLogos.columnTransformer('favIconUrl'),
        },
        cloudAuthEnabled: {
            type: Boolean,
            nullable: false,
            default: true,
        },
        googleAuthEnabled: {
            type: Boolean,
            nullable: false,
            default: true,
        },
        allowedAuthDomains: {
            type: String,
            array: true,
        },
        allowedEmbedOrigins: {
            type: String,
            array: true,
            nullable: false,
            default: [],
        },
        ssoDomain: {
            type: String,
            nullable: true,
        },
        ssoDomainVerification: {
            type: 'jsonb',
            nullable: true,
        },
        enforceAllowedAuthDomains: {
            type: Boolean,
            nullable: false,
        },
        emailAuthEnabled: {
            type: Boolean,
            nullable: false,
        },
        autoCreatePersonalProjects: {
            type: Boolean,
            nullable: false,
            default: true,
        },
        federatedAuthProviders: {
            type: 'jsonb',
            select: false,
        },
        pinnedPieces: {
            type: String,
            array: true,
            nullable: false,
        },
        pieceSelectorConfig: {
            type: 'jsonb',
            nullable: true,
        },
        auditLogRetentionDays: {
            type: Number,
            nullable: true,
        },
    },
    indices: [
        {
            name: 'idx_platform_sso_domain',
            columns: ['ssoDomain'],
            unique: true,
            where: '"ssoDomain" IS NOT NULL',
        },
    ],
    relations: {
        owner: {
            type: 'one-to-one',
            target: 'user',
            onDelete: 'RESTRICT',
            onUpdate: 'RESTRICT',
            joinColumn: {
                name: 'ownerId',
                referencedColumnName: 'id',
                foreignKeyConstraintName: 'fk_platform_user',
            },
        },
    },
})
