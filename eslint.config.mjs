import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

const reactFiles = ['**/*.{jsx,tsx}']

export default defineConfig(
  {
    ignores: ['**/node_modules', '**/dist', '**/out', 'scratch/**']
  },
  tseslint.configs.recommended,
  {
    files: reactFiles,
    ...eslintPluginReact.configs.flat.recommended,
    ...eslintPluginReact.configs.flat['jsx-runtime'],
    settings: {
      react: {
        // Pin version — "detect" calls context.getFilename(), which breaks on ESLint 10.
        version: '19.2'
      }
    }
  },
  {
    files: reactFiles,
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      // v7 "recommended" enables React Compiler rules that the codebase does not satisfy yet.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      ...eslintPluginReactRefresh.configs.vite.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }]
    }
  },
  {
    files: ['**/*.{ts,tsx,mjs,js}'],
    rules: {
      // Legacy debt: warn on any; return types are documented selectively per AGENTS.md.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ]
    }
  },
  {
    files: ['**/*.d.ts'],
    rules: {
      '@typescript-eslint/triple-slash-reference': 'off'
    }
  },
  {
    files: [
      'src/main/tools/terminal/terminal-output-parser.ts',
      'src/main/tools/terminal/terminal-exec-handler.ts',
      'src/main/tools/web/html-utils.ts'
    ],
    rules: {
      'no-control-regex': 'off',
      'no-useless-escape': 'off'
    }
  },
  eslintConfigPrettier
)
