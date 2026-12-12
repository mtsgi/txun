import { completeFromList } from '@codemirror/autocomplete'
import { LanguageSupport, StreamLanguage } from '@codemirror/language'
import type { StreamParser } from '@codemirror/language'
import type { LanguageId } from './formats'

function withKeywords(support: LanguageSupport, words: string): LanguageSupport {
  const complete = completeFromList(words.split(' ').map(label => ({ label, type: 'keyword' })))
  return new LanguageSupport(support.language, [support.support, support.language.data.of({ autocomplete: complete })])
}

function legacy(parser: StreamParser<unknown>, words: string): LanguageSupport {
  return withKeywords(new LanguageSupport(StreamLanguage.define(parser)), words)
}

const javascript = (typescript = false, jsx = false) => import('@codemirror/lang-javascript').then(module => module.javascript({ typescript, jsx }))
const cpp = (words: string) => import('@codemirror/lang-cpp').then(module => withKeywords(module.cpp(), words))

const loaders: Record<Exclude<LanguageId, 'plain'>, () => Promise<LanguageSupport>> = {
  markdown: () => import('@codemirror/lang-markdown').then(module => module.markdown({ base: module.markdownLanguage, addKeymap: false })),
  javascript: () => javascript(),
  typescript: () => javascript(true),
  jsx: () => javascript(false, true),
  tsx: () => javascript(true, true),
  vue: () => import('@codemirror/lang-vue').then(module => module.vue()),
  html: () => import('@codemirror/lang-html').then(module => module.html()),
  css: () => import('@codemirror/lang-css').then(module => module.css()),
  scss: () => import('@codemirror/lang-sass').then(module => module.sass({ indented: false })),
  json: () => import('@codemirror/lang-json').then(module => withKeywords(module.json(), 'false null true')),
  python: () => import('@codemirror/lang-python').then(module => module.python()),
  c: () => cpp('const enum extern for if return sizeof static struct switch typedef union void volatile while'),
  cpp: () => cpp('class concept constexpr for if namespace private public return struct switch template typename using virtual while'),
  csharp: () => import('@codemirror/legacy-modes/mode/clike').then(module => legacy(module.csharp, 'async await class delegate foreach interface namespace new public record return struct using var')),
  java: () => import('@codemirror/lang-java').then(module => withKeywords(module.java(), 'class final for import interface new package private public return static throws void while')),
  rust: () => import('@codemirror/lang-rust').then(module => withKeywords(module.rust(), 'async await crate enum fn for impl let match mod move mut pub struct trait use')),
  go: () => import('@codemirror/lang-go').then(module => module.go()),
  php: () => import('@codemirror/lang-php').then(module => withKeywords(module.php(), 'class echo extends foreach function namespace public require return use')),
  ruby: () => import('@codemirror/legacy-modes/mode/ruby').then(module => legacy(module.ruby, 'begin class def do else end ensure module require rescue return self yield')),
  xml: () => import('@codemirror/lang-xml').then(module => module.xml()),
  yaml: () => import('@codemirror/lang-yaml').then(module => withKeywords(module.yaml(), 'false null true')),
  toml: () => import('@codemirror/legacy-modes/mode/toml').then(module => legacy(module.toml, 'false true')),
  sql: () => import('@codemirror/lang-sql').then(module => module.sql()),
  shell: () => import('@codemirror/legacy-modes/mode/shell').then(module => legacy(module.shell, 'case do done elif else esac export fi for function if then while')),
  dockerfile: () => import('@codemirror/legacy-modes/mode/dockerfile').then(module => legacy(module.dockerFile, 'ADD ARG CMD COPY ENTRYPOINT ENV EXPOSE FROM HEALTHCHECK LABEL RUN USER VOLUME WORKDIR'))
}

const loaded = new Map<LanguageId, Promise<LanguageSupport>>()

export function loadLanguage(id: LanguageId): Promise<LanguageSupport | undefined> {
  if (id === 'plain') return Promise.resolve(undefined)
  let loading = loaded.get(id)
  if (!loading) {
    loading = loaders[id]().catch((error: unknown) => {
      loaded.delete(id)
      throw error
    })
    loaded.set(id, loading)
  }
  return loading
}
