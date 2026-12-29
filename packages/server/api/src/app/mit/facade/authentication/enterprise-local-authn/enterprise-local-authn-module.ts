import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'

// Enterprise feature removed from the MIT fork: registers no routes.
export const enterpriseLocalAuthnModule: FastifyPluginAsyncZod = async () => undefined
