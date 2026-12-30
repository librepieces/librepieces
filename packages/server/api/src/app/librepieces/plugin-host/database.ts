import { FastifyBaseLogger } from 'fastify'
import { EntityManager } from 'typeorm'
import { databaseConnection } from '../../database/database-connection'
import { PluginDatabase, Row, SqlMigration, SqlQuery } from '../sdk/server'

export const pluginDatabase = {
    forPlugin({ register }: { register: (list: SqlMigration[]) => void }): PluginDatabase {
        return {
            query: async (params) => runQuery({ manager: databaseConnection().manager, query: params }),
            transaction: async (work) => databaseConnection().transaction(async (manager) => work({
                query: async (params) => runQuery({ manager, query: params }),
            })),
            migrations: (list) => register(list),
        }
    },

    async migrate({ pluginId, migrations, log }: { pluginId: string, migrations: SqlMigration[], log: FastifyBaseLogger }): Promise<number> {
        if (migrations.length === 0) {
            return 0
        }
        const manager = databaseConnection().manager
        await manager.query(`CREATE TABLE IF NOT EXISTS "${MIGRATION_TABLE}" ("pluginId" varchar NOT NULL, "migrationId" varchar NOT NULL, "appliedAt" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY ("pluginId", "migrationId"))`)
        const applied = await runQuery({ manager, query: { sql: `SELECT "migrationId" FROM "${MIGRATION_TABLE}" WHERE "pluginId" = $1`, params: [pluginId] } })
        const done = new Set(applied.map((row) => String(row.migrationId)))
        const pending = migrations.filter((migration) => !done.has(migration.id))
        for (const migration of pending) {
            await databaseConnection().transaction(async (tx) => {
                await tx.query(migration.up)
                await tx.query(`INSERT INTO "${MIGRATION_TABLE}" ("pluginId", "migrationId") VALUES ($1, $2)`, [pluginId, migration.id])
            })
            log.info({ plugin: { id: pluginId, migration: migration.id } }, '[pluginHost] Plugin migration applied')
        }
        return pending.length
    },
}

async function runQuery({ manager, query }: { manager: EntityManager, query: SqlQuery }): Promise<Row[]> {
    const result: unknown = await manager.query(query.sql, query.params ?? [])
    return rowsOf({ result })
}

function rowsOf({ result }: { result: unknown }): Row[] {
    if (!Array.isArray(result)) {
        return []
    }
    const [first, second] = result
    if (result.length === 2 && Array.isArray(first) && typeof second === 'number') {
        return first.filter(isRow)
    }
    return result.filter(isRow)
}

function isRow(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const MIGRATION_TABLE = 'librepieces_plugin_migration'
