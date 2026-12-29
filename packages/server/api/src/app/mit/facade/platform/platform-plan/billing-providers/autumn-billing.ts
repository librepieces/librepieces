import { FastifyBaseLogger } from 'fastify'
import { BillingProvider } from '../../../../../platform/billing-provider'
import { unavailable } from '../../../unavailable'

// Hosted billing is not part of the MIT fork. Only wired up in the Cloud/Enterprise cases of app.ts.
export const autumnBillingProvider = (_log: FastifyBaseLogger): BillingProvider => unavailable<BillingProvider>('billing')
