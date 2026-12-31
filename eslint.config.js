import { globalIgnores } from 'eslint/config'
import neostandard from 'neostandard'

export default [
  globalIgnores(neostandard.resolveIgnoresFromGitignore()),
  ...neostandard({
    env: ['node', 'vitest'],
    noJsx: true
  }),
  {
    // The AICE style guide's 80-character limit, which neostandard does not
    // check. Strings are left whole, so a message or test name can be found
    // by searching for it.
    rules: {
      '@stylistic/max-len': ['error', {
        code: 80,
        ignoreUrls: true,
        ignoreStrings: true,
        ignoreTemplateLiterals: true,
        ignoreRegExpLiterals: true
      }]
    }
  }
]
