#!/usr/bin/env node
/**
 * Export Postman v2.1 collection JSON to source_directory layout.
 * Usage: node scripts/migrate-postman-json-to-source.mjs <collection.json> <output-collection-dir>
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { stringify as stringifyYaml } from 'yaml'

const INVALID_FS = /[/\\:*?"<>|]/g

function safeFileName(name) {
  return name.replace(INVALID_FS, '-').replace(/\s+/g, ' ').trim() || 'request'
}

function authToYaml(auth) {
  if (!auth || auth.type === 'noauth') return undefined
  const bucket =
    auth.oauth2 ?? auth.bearer ?? auth.basic ?? auth.apikey ?? []
  return {
    type: auth.type,
    credentials: bucket.map((e) => ({ key: e.key, value: e.value ?? '' })),
  }
}

function bodyToYaml(body) {
  if (!body?.mode) return undefined
  if (body.mode === 'raw') {
    const lang = body.options?.raw?.language
    return {
      type: lang === 'json' ? 'json' : 'text',
      content: body.raw ?? '',
    }
  }
  if (body.mode === 'urlencoded' && body.urlencoded) {
    const obj = {}
    for (const p of body.urlencoded) {
      if (p.disabled || !p.key) continue
      obj[p.key] = p.value ?? ''
    }
    return { type: 'urlencoded', content: JSON.stringify(obj, null, 2) }
  }
  if (body.mode === 'graphql' && body.graphql) {
    return {
      type: 'json',
      content: JSON.stringify(
        {
          query: body.graphql.query ?? '',
          variables: body.graphql.variables
            ? JSON.parse(body.graphql.variables || '{}')
            : {},
        },
        null,
        2,
      ),
    }
  }
  return { type: body.mode, content: body.raw ?? '' }
}

function eventsToScripts(events) {
  const scripts = []
  for (const ev of events ?? []) {
    if (!ev.script?.exec) continue
    const code = (Array.isArray(ev.script.exec) ? ev.script.exec : [ev.script.exec]).join(
      '\n',
    )
    if (ev.listen === 'test') {
      scripts.push({ type: 'afterResponse', language: 'text/javascript', code })
    }
    if (ev.listen === 'prerequest') {
      scripts.push({ type: 'beforeRequest', language: 'text/javascript', code })
    }
  }
  return scripts.length ? scripts : undefined
}

function requestToYaml(name, request, events) {
  const url =
    typeof request.url === 'string'
      ? request.url
      : (request.url?.raw ??
        [
          request.url?.protocol ? `${request.url.protocol}://` : '',
          (request.url?.host ?? []).join('.'),
          ...(request.url?.path ?? []),
        ].join('/'))

  return {
    $kind: 'http-request',
    name,
    method: request.method ?? 'GET',
    url,
    description: request.description,
    headers: (request.header ?? []).filter((h) => !h.disabled && h.key),
    body: bodyToYaml(request.body),
    auth: authToYaml(request.auth),
    scripts: eventsToScripts(events),
  }
}

async function writeFolderItems(folderPath, items) {
  for (const item of items) {
    if (item.request) {
      const fileName = `${safeFileName(item.name)}.request.yaml`
      const yaml = requestToYaml(item.name, item.request, item.event)
      await fsp.writeFile(
        path.join(folderPath, fileName),
        stringifyYaml(yaml, { lineWidth: 0 }),
        'utf8',
      )
      continue
    }
    if (item.item?.length) {
      const sub = path.join(folderPath, safeFileName(item.name))
      await fsp.mkdir(path.join(sub, '.resources'), { recursive: true })
      await fsp.writeFile(
        path.join(sub, '.resources', 'definition.yaml'),
        stringifyYaml(
          {
            $kind: 'folder',
            name: item.name,
            description: item.description,
          },
          { lineWidth: 0 },
        ),
        'utf8',
      )
      await writeFolderItems(sub, item.item)
    }
  }
}

async function writeCollection(outDir, raw) {
  await fsp.mkdir(path.join(outDir, '.resources'), { recursive: true })
  const def = {
    $kind: 'collection',
    name: raw.info.name,
    description: raw.info.description,
    _postman_id: raw.info._postman_id,
    auth: authToYaml(raw.auth),
    variables: raw.variable,
  }
  await fsp.writeFile(
    path.join(outDir, '.resources', 'definition.yaml'),
    stringifyYaml(def, { lineWidth: 0 }),
    'utf8',
  )
  await writeFolderItems(outDir, raw.item ?? [])
}

async function main() {
  const args = process.argv.slice(2)
  const clean = args[0] === '--clean'
  const rest = clean ? args.slice(1) : args
  const [jsonPath, outDir] = rest
  if (!jsonPath || !outDir) {
    console.error(
      'Usage: migrate-postman-json-to-source.mjs [--clean] <collection.json> <output-dir>',
    )
    process.exit(1)
  }
  const raw = JSON.parse(await fsp.readFile(jsonPath, 'utf8'))
  if (clean) {
    await fsp.rm(outDir, { recursive: true, force: true })
  }
  await fsp.mkdir(outDir, { recursive: true })
  await writeCollection(outDir, raw)
  console.error(`Wrote ${outDir}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})