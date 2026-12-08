#!/usr/bin/env node
import fsp from 'node:fs/promises'
import path from 'node:path'
import { stringify as stringifyYaml } from 'yaml'

async function main() {
  const [jsonPath, envDir] = process.argv.slice(2)
  if (!jsonPath || !envDir) {
    console.error('Usage: migrate-postman-env-to-source.mjs <environment.json> <environments-dir>')
    process.exit(1)
  }
  const raw = JSON.parse(await fsp.readFile(jsonPath, 'utf8'))
  const outName = `${raw.name}.environment.yaml`
  const doc = {
    $kind: 'environment',
    name: raw.name,
    id: raw.id,
    values: (raw.values ?? []).map((v) => ({
      key: v.key,
      value: v.value ?? '',
      enabled: v.enabled !== false,
      ...(v.type === 'secret' || /secret|password/i.test(v.key) ? { secret: true } : {}),
    })),
  }
  await fsp.mkdir(envDir, { recursive: true })
  await fsp.writeFile(
    path.join(envDir, outName),
    stringifyYaml(doc, { lineWidth: 0 }),
    'utf8',
  )
  console.error(`Wrote ${outName}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})