import { GetPieceUsageResponse, PrincipalType } from '@activepieces/shared'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { securityAccess } from '../../../core/security/authorization/fastify-security'
import { pieceMetadataService } from '../../../pieces/metadata/piece-metadata-service'
import { platformMustHaveFeatureEnabled } from '../authentication/ee-authorization'

export const platformPieceModule: FastifyPluginAsyncZod = async () => undefined

export const platformPieceUsageController: FastifyPluginAsyncZod = async (app) => {
    app.addHook('preHandler', platformMustHaveFeatureEnabled((platform) => platform.plan.managePiecesEnabled))
    app.get('/:name/usage', GetPieceUsageRequest, async (req): Promise<GetPieceUsageResponse> => {
        return pieceMetadataService(req.log).getUsage({
            pieceName: decodeURIComponent(req.params.name),
            platformId: req.principal.platform.id,
        })
    })
}

const GetPieceUsageRequest = {
    config: {
        security: securityAccess.platformAdminOnly([PrincipalType.USER, PrincipalType.SERVICE]),
    },
    schema: {
        params: z.object({
            name: z.string(),
        }),
        response: {
            200: GetPieceUsageResponse,
        },
    },
}
