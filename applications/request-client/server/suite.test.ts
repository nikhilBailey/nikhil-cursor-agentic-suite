import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blankAuthorizationFields } from '../src/lib/authorization.ts'
import {
  createAuthorizationFile,
  updateAuthorizationFile,
  updateTestUserNotes,
  writeEnvironmentVariables,
  writeRequest,
  writeTestUser,
} from './sourceScan.ts'
import { scanSuiteDirectory } from './suite.ts'

let tmpDir = ''

beforeEach(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'request-client-suite-'))
})

afterEach(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true })
})

describe('scanSuiteDirectory', () => {
  it('loads collections and environments from a folder', async () => {
    await fsp.writeFile(
      path.join(tmpDir, 'Demo.postman_collection.json'),
      JSON.stringify({
        info: { name: 'Demo', _postman_id: 'demo-id' },
        item: [],
      }),
    )
    await fsp.writeFile(
      path.join(tmpDir, 'Local.postman_environment.json'),
      JSON.stringify({
        name: 'Local',
        values: [{ key: 'host', value: 'http://localhost' }],
      }),
    )

    const result = await scanSuiteDirectory(tmpDir)
    expect(result.collections).toHaveLength(1)
    expect(result.collections[0]?.name).toBe('Demo')
    expect(result.environments).toHaveLength(1)
    expect(result.environments[0]?.variables.host).toBe('http://localhost')
  })

  it('keeps legacy json environments selectable when files share an id', async () => {
    const shared = '7469642d-6665-6465-7261-74696f6e732d'
    for (const name of ['Dev.postman_environment.json', 'QA.postman_environment.json']) {
      await fsp.writeFile(
        path.join(tmpDir, name),
        JSON.stringify({
          id: shared,
          name: name.replace('.postman_environment.json', ''),
          values: [{ key: 'host', value: name, enabled: true }],
        }),
      )
    }

    const result = await scanSuiteDirectory(tmpDir)
    expect(new Set(result.environments.map((env) => env.id)).size).toBe(2)
    expect(result.environments.map((env) => env.name).sort()).toEqual(['Dev', 'QA'])
  })

  it('keeps environments selectable when source files share an id', async () => {
    await fsp.mkdir(path.join(tmpDir, 'collections'))
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    const shared = '7469642d-6665-6465-7261-74696f6e732d'
    for (const name of ['Shared Id Env - Dev', 'Shared Id Env - QA']) {
      await fsp.writeFile(
        path.join(tmpDir, 'environments', `${name}.environment.yaml`),
        [
          '$kind: environment',
          `name: ${name}`,
          `id: ${shared}`,
          'values:',
          '  - key: host',
          `    value: ${name}`,
          '    enabled: true',
          '',
        ].join('\n'),
      )
    }

    const result = await scanSuiteDirectory(tmpDir)
    const ids = result.environments.map((env) => env.id)
    expect(new Set(ids).size).toBe(2)
    expect(result.environments.map((env) => env.name).sort()).toEqual([
      'Shared Id Env - Dev',
      'Shared Id Env - QA',
    ])
  })

  it('loads test users from folders next to collections', async () => {
    await fsp.mkdir(path.join(tmpDir, 'collections'))
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    await fsp.mkdir(path.join(tmpDir, 'test-users', 'QA'), { recursive: true })
    await fsp.mkdir(path.join(tmpDir, 'test-users', 'Dev'))
    await fsp.writeFile(
      path.join(tmpDir, 'test-users', 'QA', 'admin.user.yaml'),
      [
        '$kind: test-user',
        'name: QA admin',
        'username: qa-admin@example.com',
        'password: Password1',
        'notes: Throwaway QA sign-in',
        '',
      ].join('\n'),
    )
    await fsp.writeFile(
      path.join(tmpDir, 'test-users', 'Dev', 'local.user.yaml'),
      ['username: dev-user', 'password: Password1', ''].join('\n'),
    )
    await fsp.writeFile(path.join(tmpDir, 'test-users', 'QA', 'notes.txt'), 'ignore me')
    await fsp.writeFile(
      path.join(tmpDir, 'test-users', 'QA', 'broken.user.yaml'),
      'username: missing-password\n',
    )

    const result = await scanSuiteDirectory(tmpDir)
    expect(result.testUsers.map((folder) => folder.name)).toEqual(['Dev', 'QA'])
    expect(result.testUsers[0]?.users[0]).toMatchObject({
      name: 'dev-user',
      username: 'dev-user',
      password: 'Password1',
      notes: null,
    })
    expect(result.testUsers[1]?.users).toEqual([
      expect.objectContaining({
        name: 'QA admin',
        username: 'qa-admin@example.com',
        password: 'Password1',
        notes: 'Throwaway QA sign-in',
      }),
    ])
    expect(result.warnings.some((warning) => warning.includes('broken.user.yaml'))).toBe(true)
  })

  it('writes a new test user into a folder and refuses path escapes', async () => {
    await fsp.mkdir(path.join(tmpDir, 'collections'))
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    await writeTestUser(tmpDir, {
      folder: 'QA',
      name: 'Added user',
      username: 'added@example.com',
      password: 'Password1',
      notes: 'Throwaway',
    })

    const result = await scanSuiteDirectory(tmpDir)
    expect(result.testUsers).toEqual([
      {
        name: 'QA',
        users: [
          expect.objectContaining({
            name: 'Added user',
            username: 'added@example.com',
            password: 'Password1',
            notes: 'Throwaway',
            sourceFile: 'test-users/QA/added@example.com.user.yaml',
          }),
        ],
      },
    ])
    await expect(
      writeTestUser(tmpDir, {
        folder: '../outside',
        username: 'added@example.com',
        password: 'Password1',
      }),
    ).rejects.toThrow(/path separators/)
    await expect(
      writeTestUser(tmpDir, {
        folder: 'QA',
        username: 'added@example.com',
        password: 'Password1',
      }),
    ).rejects.toThrow(/already exists/)
  })

  it('updates and clears test user notes without changing the password', async () => {
    await fsp.mkdir(path.join(tmpDir, 'collections'))
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    await writeTestUser(tmpDir, {
      folder: 'QA',
      username: 'added@example.com',
      password: 'Password1',
      notes: 'Throwaway',
    })
    const sourceFile = 'test-users/QA/added@example.com.user.yaml'

    await updateTestUserNotes(tmpDir, sourceFile, 'Edited note')
    let result = await scanSuiteDirectory(tmpDir)
    expect(result.testUsers[0]?.users[0]).toMatchObject({
      password: 'Password1',
      notes: 'Edited note',
    })

    await updateTestUserNotes(tmpDir, sourceFile, '   ')
    result = await scanSuiteDirectory(tmpDir)
    expect(result.testUsers[0]?.users[0]?.notes).toBeNull()
    expect(result.testUsers[0]?.users[0]?.password).toBe('Password1')

    await expect(updateTestUserNotes(tmpDir, '../secrets.user.yaml', 'nope')).rejects.toThrow(
      /test-users/,
    )
  })

  it('updates request yaml without touching scripts', async () => {
    const collectionDir = path.join(tmpDir, 'collections', 'Demo')
    await fsp.mkdir(path.join(collectionDir, '.resources'), { recursive: true })
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    await fsp.writeFile(
      path.join(collectionDir, '.resources', 'definition.yaml'),
      ['name: Demo', ''].join('\n'),
    )
    const sourceFile = 'collections/Demo/sample.request.yaml'
    await fsp.writeFile(
      path.join(collectionDir, 'sample.request.yaml'),
      [
        '$kind: http-request',
        'name: Sample',
        'method: GET',
        'url: "{{host}}/old"',
        'headers:',
        '  - key: Accept',
        '    value: application/json',
        '    type: text',
        '  - key: Authorization',
        '    value: Bearer {{token}}',
        '    type: text',
        '    disabled: true',
        'body:',
        '  type: json',
        '  content: |-\n    {"old":true}',
        'scripts:',
        '  - type: afterResponse',
        '    language: text/javascript',
        '    code: pm.test("ok", () => {});',
        '',
      ].join('\n'),
    )

    await writeRequest(tmpDir, sourceFile, {
      method: 'post',
      url: '{{host}}/new',
      headers: { Accept: 'application/json', 'X-Test': 'yes' },
      body: '',
    })

    const text = await fsp.readFile(path.join(collectionDir, 'sample.request.yaml'), 'utf8')
    expect(text).toContain('method: POST')
    expect(text).toContain('url: "{{host}}/new"')
    expect(text).toContain('key: X-Test')
    expect(text).not.toContain('body:')
    expect(text).toContain('pm.test("ok"')

    const result = await scanSuiteDirectory(tmpDir)
    const request = result.collections[0]?.raw.item[0]?.request
    expect(request?.method).toBe('POST')
    expect(request?.header).toEqual([
      { key: 'Accept', value: 'application/json', type: 'text' },
      { key: 'X-Test', value: 'yes', type: 'text' },
    ])
    expect(request?.body).toBeUndefined()
    expect(result.collections[0]?.raw.item[0]?.sourceFile).toBe(sourceFile)

    await expect(writeRequest(tmpDir, '../outside.request.yaml', {
      method: 'GET',
      url: '/',
      headers: {},
      body: '',
    })).rejects.toThrow(/collections/)
  })

  it('refuses to write environment yaml outside environments/', async () => {
    await fsp.mkdir(path.join(tmpDir, 'environments'), { recursive: true })
    await fsp.writeFile(
      path.join(tmpDir, 'environments', 'Local.environment.yaml'),
      [
        '$kind: environment',
        'name: Local',
        'values:',
        '  - key: host',
        '    value: http://localhost',
        '    enabled: true',
        '',
      ].join('\n'),
    )

    await writeEnvironmentVariables(tmpDir, 'environments/Local.environment.yaml', {
      host: 'http://127.0.0.1',
    })
    const text = await fsp.readFile(path.join(tmpDir, 'environments', 'Local.environment.yaml'), 'utf8')
    expect(text).toContain('http://127.0.0.1')

    const jwt =
      'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxYWY1YTdhNi01MDBiLTQ1ZTMtYjViYi03Y2NiZWVlMWM3MDYifQ.sig'
    await writeEnvironmentVariables(tmpDir, 'environments/Local.environment.yaml', {
      'access-token': jwt,
    })
    const patched = await fsp.readFile(
      path.join(tmpDir, 'environments', 'Local.environment.yaml'),
      'utf8',
    )
    const { parse } = await import('yaml')
    const doc = parse(patched) as { values: Array<{ key: string; value: string }> }
    expect(doc.values.find((v) => v.key === 'access-token')?.value).toBe(jwt)

    await expect(
      writeEnvironmentVariables(tmpDir, '../secrets.environment.yaml', { host: 'x' }),
    ).rejects.toThrow(/environments/)
  })

  it('stores authorization secrets beside the yaml and can switch grants', async () => {
    await fsp.mkdir(path.join(tmpDir, 'collections'))
    await fsp.mkdir(path.join(tmpDir, 'environments'))
    const sourceFile = await createAuthorizationFile(tmpDir, {
      ...blankAuthorizationFields(),
      name: 'App QA',
      grant: 'client_credentials',
      tokenUrl: '{{auth-host}}/oauth/token',
      clientId: 'pasted-id',
      clientSecret: 'pasted-secret',
      scope: 'openid',
    })

    const yaml = await fsp.readFile(path.join(tmpDir, sourceFile), 'utf8')
    const secret = await fsp.readFile(
      path.join(tmpDir, 'sensitive', 'authorizations', 'app-qa.client-secret'),
      'utf8',
    )
    expect(yaml).not.toContain('pasted-secret')
    expect(yaml).toContain('grant: client_credentials')
    expect(secret).toBe('pasted-secret\n')

    await fsp.writeFile(path.join(tmpDir, sourceFile), `${yaml}clientSecret: from-yaml\n`)
    const loaded = await scanSuiteDirectory(tmpDir)
    expect(loaded.authorizations[0]?.clientSecret).toBe('pasted-secret')

    await updateAuthorizationFile(tmpDir, sourceFile, {
      ...blankAuthorizationFields(),
      name: 'App QA browser',
      grant: 'authorization_code',
      tokenUrl: 'https://auth.example.com/oauth/token',
      authorizeUrl: 'https://auth.example.com/oauth/authorize',
      redirectUri: 'http://127.0.0.1:8182/callback',
      clientId: 'pasted-id',
      clientSecret: '',
    })

    const result = await scanSuiteDirectory(tmpDir)
    expect(result.authorizations).toEqual([
      expect.objectContaining({
        id: 'authorization:app-qa',
        name: 'App QA browser',
        grant: 'authorization_code',
        clientSecret: '',
        sourceFile,
      }),
    ])
    await expect(
      fsp.stat(path.join(tmpDir, 'sensitive', 'authorizations', 'app-qa.client-secret')),
    ).rejects.toThrow()

    await expect(
      updateAuthorizationFile(tmpDir, '../authorizations/app-qa.authorization.yaml', {
        ...blankAuthorizationFields(),
        name: 'Nope',
        grant: 'client_credentials',
      }),
    ).rejects.toThrow(/authorizations/)
    await expect(
      createAuthorizationFile(tmpDir, {
        ...blankAuthorizationFields(),
        name: 'App QA',
        grant: 'client_credentials',
      }),
    ).rejects.toThrow(/already exists/)
  })
})