import { SeekPage } from '@activepieces/core-utils'
import {
    CreatePlatformEventDestinationRequestBody,
    EventDestination,
    ListPlatformEventDestinationsRequestBody,
    PrincipalType,
    TestPlatformEventDestinationRequestBody,
    TestPlatformEventDestinationResponse,
    UpdatePlatformEventDestinationRequestBody,
} from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { z } from 'zod'
import { securityAccess } from '../../../core/security/authorization/fastify-security'
import { eventDestinationTestRateLimit } from '../../../core/security/rate-limit'
import { eventDestinationHooks } from '../../../event-destinations/event-destinations-hooks'
import { eventDestinationService } from '../../../event-destinations/event-destinations.service'
import { pluginPlan } from '../../plugin-host/plan'
import { platformMustHaveFeatureEnabled } from '../authentication/ee-authorization'
import { eventDestinationEntitlementHooks } from './event-destination-entitlement-hooks'

export const eventDestinationsController: FastifyPluginAsyncZod = async (app) => {
    startDelivery({ log: app.log })
    app.addHook('preHandler', platformMustHaveFeatureEnabled((platform) => platform.plan.eventStreamingEnabled))

    app.get('/', ListEventDestinationsRequest, async (req): Promise<SeekPage<EventDestination>> => {
        return eventDestinationService(req.log).list({
            platformId: req.principal.platform.id,
            cursorRequest: req.query.cursor ?? null,
            limit: req.query.limit,
        })
    })

    app.post('/', CreateEventDestinationRequest, async (req, reply) => {
        const destination = await eventDestinationService(req.log).create({
            platformId: req.principal.platform.id,
            request: req.body,
        })
        return reply.status(StatusCodes.CREATED).send(destination)
    })

    app.post('/test', TestEventDestinationRequest, async (req): Promise<TestPlatformEventDestinationResponse> => {
        return eventDestinationService(req.log).test({
            platformId: req.principal.platform.id,
            url: req.body.url,
            event: req.body.event,
            format: req.body.format,
            headers: req.body.headers,
        })
    })

    app.post('/:id', UpdateEventDestinationRequest, async (req): Promise<EventDestination> => {
        return eventDestinationService(req.log).update({
            id: req.params.id,
            platformId: req.principal.platform.id,
            request: req.body,
        })
    })

    app.delete('/:id', DeleteEventDestinationRequest, async (req, reply) => {
        await eventDestinationService(req.log).delete({
            id: req.params.id,
            platformId: req.principal.platform.id,
        })
        return reply.status(StatusCodes.NO_CONTENT).send()
    })
}

function startDelivery({ log }: StartDeliveryParams): void {
    if (delivery.started || !pluginPlan.isGranted({ feature: 'eventStreamingEnabled' })) {
        return
    }
    delivery.started = true
    eventDestinationHooks.set(eventDestinationEntitlementHooks)
    eventDestinationService(log).setup()
}

const delivery = { started: false }

const PLATFORM_ADMIN = securityAccess.platformAdminOnly([PrincipalType.USER, PrincipalType.SERVICE])

const IdParams = z.object({ id: z.string() })

const ListEventDestinationsRequest = {
    config: { security: PLATFORM_ADMIN },
    schema: { querystring: ListPlatformEventDestinationsRequestBody },
}

const CreateEventDestinationRequest = {
    config: { security: PLATFORM_ADMIN },
    schema: { body: CreatePlatformEventDestinationRequestBody },
}

const TestEventDestinationRequest = {
    config: { security: PLATFORM_ADMIN, rateLimit: eventDestinationTestRateLimit },
    schema: { body: TestPlatformEventDestinationRequestBody },
}

const UpdateEventDestinationRequest = {
    config: { security: PLATFORM_ADMIN },
    schema: { params: IdParams, body: UpdatePlatformEventDestinationRequestBody },
}

const DeleteEventDestinationRequest = {
    config: { security: PLATFORM_ADMIN },
    schema: { params: IdParams },
}

type StartDeliveryParams = {
    log: FastifyBaseLogger
}
