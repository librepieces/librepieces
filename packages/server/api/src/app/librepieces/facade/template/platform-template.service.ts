import { ActivepiecesError, ErrorCode, isNil } from '@activepieces/core-utils'
import { Template } from '@activepieces/shared'
import { system } from '../../../helper/system/system'
import { CustomTemplateInput, CustomTemplateUpdate, platformTemplatesPort } from '../../ports'

export const platformTemplateService = () => ({
    create: ({ platformId, ...template }: { platformId: string | undefined } & CustomTemplateInput): Promise<Template> => {
        if (isNil(platformId)) {
            throw new ActivepiecesError({
                code: ErrorCode.VALIDATION,
                params: { message: 'platformId is required to create a custom template' },
            })
        }
        return platformTemplatesPort.get(system.globalLogger()).create({ platformId, template })
    },

    update: ({ id, params, flows, pieces }: UpdateParams): Promise<Template> =>
        platformTemplatesPort.get(system.globalLogger()).update({ id, template: { ...params, flows, pieces } }),
})

type UpdateParams = {
    id: string
    params: CustomTemplateUpdate
    flows: CustomTemplateInput['flows'] | undefined
    pieces: CustomTemplateInput['pieces'] | undefined
}
