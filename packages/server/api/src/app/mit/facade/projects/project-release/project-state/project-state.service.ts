import { FieldType, PopulatedTable, TableState } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'

// Serialises a table into the MIT TableState shape (from @activepieces/shared).
export const projectStateService = (_log: FastifyBaseLogger) => ({
    getTableState(table: PopulatedTable): TableState {
        return {
            id: table.id,
            name: table.name,
            externalId: table.externalId,
            status: table.status ?? null,
            trigger: table.trigger ?? null,
            fields: table.fields.map((field) => ({
                name: field.name,
                type: field.type,
                externalId: field.externalId,
                data: field.type === FieldType.STATIC_DROPDOWN ? { options: field.data.options } : null,
            })),
        }
    },
})
