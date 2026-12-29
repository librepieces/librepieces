import { isNil } from '@activepieces/core-utils'
import { FileCompression, FileType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { fileRepo, fileService } from '../../file/file.service'
import { s3Helper } from '../../file/s3-helper'
import { PluginFileRef, PluginFiles } from '../sdk/server'

export const pluginFiles = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): PluginFiles {
        return {
            save: async ({ platformId, projectId, type, fileName, data }) => {
                const file = await fileService(log).save({
                    platformId,
                    projectId: projectId ?? undefined,
                    type: fileTypeOf({ pluginId, value: type }),
                    fileName,
                    data: Buffer.from(data),
                    size: data.byteLength,
                    compression: FileCompression.NONE,
                })
                return { id: file.id }
            },
            read: async (ref) => {
                const { data } = await fileService(log).getDataOrThrow({
                    fileId: ref.id,
                    platformId: ref.platformId,
                    projectId: ref.projectId ?? undefined,
                })
                return new Uint8Array(data)
            },
            delete: async (ref) => deleteFile({ ref, log }),
        }
    },
}

async function deleteFile({ ref, log }: { ref: PluginFileRef, log: FastifyBaseLogger }): Promise<void> {
    const file = await fileRepo().findOneBy({
        id: ref.id,
        platformId: ref.platformId,
        ...(isNil(ref.projectId) ? {} : { projectId: ref.projectId }),
    })
    if (isNil(file)) {
        return
    }
    if (!isNil(file.s3Key)) {
        await s3Helper(log).deleteFiles([file.s3Key])
    }
    await fileRepo().delete({ id: file.id, platformId: ref.platformId })
}

function fileTypeOf({ pluginId, value }: { pluginId: string, value: string }): FileType {
    const type = Object.values(FileType).find((candidate) => candidate === value)
    if (isNil(type)) {
        throw new Error(`[pluginHost] Plugin ${pluginId} saves a file with unknown type ${value}`)
    }
    return type
}
