import base from '../../packages/server/api/vitest.config'

export default { ...base, test: { ...base.test, include: ['packages/server/api/test/**/*.test.ts'] } }
