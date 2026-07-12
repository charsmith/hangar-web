import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTypeScript from 'eslint-config-next/typescript'
export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  { rules: { 'react-hooks/immutability': 'off' } },
  globalIgnores(['.next/**', 'node_modules/**', 'coverage/**', 'next-env.d.ts']),
])
