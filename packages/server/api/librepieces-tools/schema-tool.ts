/* eslint-disable no-console */
// LibrePieces tooling (not part of the server build).
//
//   dump   <tables.json> <out.json>  Runs every MIT migration, blocking then background (as
//                                    src/migrate.ts does), on an empty in-memory
//                                    PGlite database (Community edition) and writes
//                                    the schema of the listed tables.
//   verify <tables.json>             ("*" = every table) Same database, then asks TypeORM which schema
//                                    changes the registered entities would need.
//                                    Prints the statements touching the listed tables;
//                                    exits 1 if there is any.
//
// Run from packages/server/api with tsx:
//   AP_EDITION=ce node <tsx>/cli.mjs librepieces-tools/schema-tool.ts dump tables.json schema.json

import fs from 'node:fs'
import { types } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite/vector'
import { DataSource } from 'typeorm'
import { PGliteDriver } from 'typeorm-pglite'
import { commonProperties } from '../src/app/database/database-connection'
import { getBackgroundMigrations, getMigrations } from '../src/app/database/postgres-connection'

async function migratedDataSource(): Promise<DataSource> {
    const ds = new DataSource({
        type: 'postgres',
        driver: new PGliteDriver({
            extensions: { vector },
            serializers: { [types.BOOL]: (v: unknown) => (v === true || v === 'true' || v === 1 ? 'TRUE' : 'FALSE') },
        }).driver,
        migrationsRun: false,
        migrationsTransactionMode: 'each',
        migrations: getMigrations(),
        synchronize: false,
        ...commonProperties,
        logging: false,
    })
    await ds.initialize()
    await ds.runMigrations({ transaction: 'each' })
    for (const BackgroundMigrationClass of getBackgroundMigrations()) {
        const queryRunner = ds.createQueryRunner()
        try {
            await new BackgroundMigrationClass().up(queryRunner)
        }
        finally {
            await queryRunner.release()
        }
    }
    return ds
}

async function dump(ds: DataSource, tables: string[]): Promise<unknown> {
    const q = (sql: string, params: unknown[] = []) => ds.query(sql, params)
    const out: Record<string, unknown> = {}
    for (const table of tables) {
        const columns = await q(`
            SELECT column_name, data_type, udt_name, character_maximum_length, is_nullable, column_default, ordinal_position
            FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [table])
        if (columns.length === 0) {
            out[table] = null
            continue
        }
        const primaryKey = await q(`
            SELECT kcu.column_name, tc.constraint_name FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
            WHERE tc.table_schema = 'public' AND tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY' ORDER BY kcu.ordinal_position`, [table])
        const indexes = await q(`
            SELECT i.relname AS name, ix.indisunique AS unique, pg_get_expr(ix.indpred, ix.indrelid) AS predicate,
                   array_to_json(ARRAY(SELECT a.attname FROM unnest(ix.indkey) WITH ORDINALITY k(attnum, ord)
                        JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum ORDER BY k.ord)) AS columns,
                   pg_get_indexdef(ix.indexrelid) AS definition,
                   EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = ix.indexrelid) AS backs_constraint
            FROM pg_index ix JOIN pg_class t ON t.oid = ix.indrelid JOIN pg_class i ON i.oid = ix.indexrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = 'public' AND t.relname = $1 AND NOT ix.indisprimary ORDER BY i.relname`, [table])
        const uniques = await q(`
            SELECT c.conname AS name, array_to_json(ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.ord)) AS columns
            FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
            WHERE t.relname = $1 AND c.contype = 'u' ORDER BY c.conname`, [table])
        const foreignKeys = await q(`
            SELECT c.conname AS name, a.attname AS column, rt.relname AS ref_table, ra.attname AS ref_column,
                   c.confdeltype AS on_delete, c.confupdtype AS on_update
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid JOIN pg_class rt ON rt.oid = c.confrelid
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = c.confkey[1]
            WHERE t.relname = $1 AND c.contype = 'f' ORDER BY c.conname`, [table])
        const checks = await q(`
            SELECT c.conname AS name, pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid WHERE t.relname = $1 AND c.contype = 'c' ORDER BY c.conname`, [table])
        out[table] = { columns, primaryKey, indexes, uniques, foreignKeys, checks }
    }
    return out
}

async function verify(ds: DataSource, tables: string[]): Promise<number> {
    const sqlInMemory = await ds.driver.createSchemaBuilder().log()
    const touches = (query: string) => tables.includes('*') || tables.some((t) => query.includes(`"${t}"`))
    const relevant = sqlInMemory.upQueries.map((q) => q.query).filter(touches)
    for (const query of relevant) console.log(query)
    console.error(`${relevant.length} pending schema change(s) on the listed tables (${sqlInMemory.upQueries.length} in total)`)
    return relevant.length
}

async function main(): Promise<void> {
    const [command, tablesFile, outFile] = process.argv.slice(2)
    const tables: string[] = JSON.parse(fs.readFileSync(tablesFile, 'utf8'))
    const ds = await migratedDataSource()
    try {
        if (command === 'dump') {
            fs.writeFileSync(outFile, JSON.stringify(await dump(ds, tables), null, 1))
            console.error(`schema of ${tables.length} table(s) written to ${outFile}`)
        }
        else if (command === 'verify') {
            process.exitCode = (await verify(ds, tables)) > 0 ? 1 : 0
        }
        else {
            throw new Error(`unknown command ${command}`)
        }
    }
    finally {
        await ds.destroy()
    }
}

main().catch((error) => {
    console.error(error)
    process.exit(2)
})
