import React from 'react'
import { File, Folder } from 'lucide-react'

/**
 * Mapping of exact filenames (case-insensitive) to their Devicon class names.
 */
const FILENAME_MAP: Record<string, string> = {
  dockerfile: 'devicon-docker-plain',
  containerfile: 'devicon-docker-plain',
  makefile: 'devicon-cmake-plain', // Fallback to cmake or generic devicon if makefile doesn't exist
  jenkinsfile: 'devicon-jenkins-line',
  'package.json': 'devicon-npm-original-wordmark',
  'package-lock.json': 'devicon-npm-original-wordmark',
  'yarn.lock': 'devicon-yarn-original',
  'pnpm-lock.yaml': 'devicon-pnpm-plain',
  'bun.lockb': 'devicon-bun-plain',
  'bun.lock': 'devicon-bun-plain',
  'tsconfig.json': 'devicon-typescript-plain',
  'jsconfig.json': 'devicon-javascript-plain',
  'webpack.config.js': 'devicon-webpack-plain',
  'webpack.config.ts': 'devicon-webpack-plain',
  'vite.config.js': 'devicon-vite-plain',
  'vite.config.ts': 'devicon-vite-plain',
  'tailwind.config.js': 'devicon-tailwindcss-original',
  'tailwind.config.ts': 'devicon-tailwindcss-original',
  '.gitignore': 'devicon-git-plain',
  '.gitattributes': 'devicon-git-plain',
  '.gitmodules': 'devicon-git-plain',
  '.eslintrc': 'devicon-eslint-original',
  '.eslintrc.js': 'devicon-eslint-original',
  '.eslintrc.json': 'devicon-eslint-original',
  'eslint.config.js': 'devicon-eslint-original',
  '.prettierrc': 'devicon-prettier-original',
  '.prettierrc.json': 'devicon-prettier-original',
  '.prettierrc.yaml': 'devicon-prettier-original',
  '.prettierrc.yml': 'devicon-prettier-original',
  '.prettierignore': 'devicon-prettier-original',
  '.babelrc': 'devicon-babel-plain',
  gemfile: 'devicon-ruby-plain',
  rakefile: 'devicon-ruby-plain',
  procfile: 'devicon-heroku-original',
  vagrantfile: 'devicon-vagrant-plain',
  'cargo.toml': 'devicon-rust-plain',
  'cargo.lock': 'devicon-rust-plain',
  'go.mod': 'devicon-go-plain',
  'go.sum': 'devicon-go-plain',
  'composer.json': 'devicon-composer-line',
  'composer.lock': 'devicon-composer-line',
  '.env': 'devicon-dotenv-plain',
  '.env.local': 'devicon-dotenv-plain',
  '.env.development': 'devicon-dotenv-plain',
  '.env.production': 'devicon-dotenv-plain',
  '.env.test': 'devicon-dotenv-plain'
}

/**
 * Mapping of file extensions to their Devicon class names.
 */
const EXTENSION_MAP: Record<string, string> = {
  // JavaScript & TypeScript
  js: 'devicon-javascript-plain',
  jsx: 'devicon-react-original',
  ts: 'devicon-typescript-plain',
  tsx: 'devicon-react-original',
  mjs: 'devicon-javascript-plain',
  cjs: 'devicon-javascript-plain',

  // Markup & Styling
  html: 'devicon-html5-plain',
  htm: 'devicon-html5-plain',
  css: 'devicon-css3-plain',
  scss: 'devicon-sass-original',
  sass: 'devicon-sass-original',
  less: 'devicon-less-plain-wordmark',
  styl: 'devicon-stylus-original',

  // Python
  py: 'devicon-python-plain',
  pyw: 'devicon-python-plain',
  ipynb: 'devicon-jupyter-plain',

  // Ruby
  rb: 'devicon-ruby-plain',

  // Go
  go: 'devicon-go-plain',

  // Rust
  rs: 'devicon-rust-plain',

  // C/C++
  c: 'devicon-c-plain',
  cpp: 'devicon-cplusplus-plain',
  cc: 'devicon-cplusplus-plain',
  cxx: 'devicon-cplusplus-plain',
  h: 'devicon-c-plain',
  hpp: 'devicon-cplusplus-plain',
  hh: 'devicon-cplusplus-plain',

  // C#
  cs: 'devicon-csharp-plain',

  // Java & JVM
  java: 'devicon-java-plain',
  class: 'devicon-java-plain',
  jar: 'devicon-java-plain',
  gradle: 'devicon-gradle-plain',
  kt: 'devicon-kotlin-plain',
  kts: 'devicon-kotlin-plain',
  scala: 'devicon-scala-plain',
  sc: 'devicon-scala-plain',
  groovy: 'devicon-groovy-plain',

  // PHP
  php: 'devicon-php-plain',

  // Swift & Objective-C
  swift: 'devicon-swift-plain',
  m: 'devicon-apple-plain',
  mm: 'devicon-apple-plain',

  // Shell scripting
  sh: 'devicon-bash-plain',
  bash: 'devicon-bash-plain',
  zsh: 'devicon-bash-plain',
  fish: 'devicon-bash-plain',
  bat: 'devicon-windows8-original',
  cmd: 'devicon-windows8-original',
  ps1: 'devicon-powershell-plain',

  // Structured / Config Data
  json: 'devicon-json-plain',
  yaml: 'devicon-yaml-plain',
  yml: 'devicon-yaml-plain',
  toml: 'devicon-toml-plain',
  xml: 'devicon-xml-plain',
  ini: 'devicon-cog-plain',
  conf: 'devicon-cog-plain',
  cfg: 'devicon-cog-plain',

  // Markup / Docs
  md: 'devicon-markdown-original',
  mdx: 'devicon-markdown-original',

  // Database
  sql: 'devicon-sqlite-plain',
  sqlite: 'devicon-sqlite-plain',
  db: 'devicon-sqlite-plain',

  // Other languages
  lua: 'devicon-lua-plain',
  dart: 'devicon-dart-plain',
  r: 'devicon-r-original',
  pl: 'devicon-perl-plain',
  pm: 'devicon-perl-plain',
  clj: 'devicon-clojure-plain',
  cljs: 'devicon-clojure-plain',
  hs: 'devicon-haskell-plain',
  ml: 'devicon-ocaml-plain',
  mli: 'devicon-ocaml-plain',
  elm: 'devicon-elm-plain',
  ex: 'devicon-elixir-plain',
  exs: 'devicon-elixir-plain',
  erl: 'devicon-erlang-plain',
  hrl: 'devicon-erlang-plain',
  coffee: 'devicon-coffeescript-plain',
  vue: 'devicon-vuejs-plain',
  svelte: 'devicon-svelte-plain',
  graphql: 'devicon-graphql-plain',
  gql: 'devicon-graphql-plain',
  cmake: 'devicon-cmake-plain'
}

interface RenderFileIconInput {
  path: string
  isFolder: boolean
  isSelected?: boolean
  className?: string
}

/**
 * Resolves the appropriate brand icon (via Devicon) or fallback Lucide icons (Folder/File).
 *
 * Supports named options for clean configuration and uses the `colored` class
 * to display authentic brand colors for programming languages.
 */
export function renderFileIcon({
  path,
  isFolder,
  isSelected = false,
  className = 'w-3.5 h-3.5'
}: RenderFileIconInput): React.ReactNode {
  if (isFolder) {
    return (
      <Folder
        className={`${className} shrink-0 ${isSelected ? 'text-accent-foreground' : 'text-accent'}`}
      />
    )
  }

  const basename = path.split(/[/\\]/).pop() || path
  const filenameLower = basename.toLowerCase()

  // 1. Try exact filename match
  let deviconClass = FILENAME_MAP[filenameLower]

  // 2. Try extension match
  if (!deviconClass && filenameLower.includes('.')) {
    const ext = filenameLower.split('.').pop() || ''
    deviconClass = EXTENSION_MAP[ext]
  }

  if (deviconClass) {
    return (
      <i
        className={`${deviconClass} colored shrink-0 inline-flex items-center justify-center overflow-hidden ${className}`}
        style={{
          width: '0.875rem',
          height: '0.875rem',
          fontSize: '0.875rem',
          lineHeight: '1',
          verticalAlign: 'middle'
        }}
        aria-hidden="true"
      />
    )
  }

  // 3. Fallback to generic File icon
  return (
    <File
      className={`${className} shrink-0 ${
        isSelected ? 'text-accent-foreground' : 'text-muted-foreground'
      }`}
    />
  )
}
