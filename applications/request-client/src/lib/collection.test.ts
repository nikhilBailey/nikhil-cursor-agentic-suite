import { describe, expect, it } from 'vitest'
import fixture from './fixtures/sample-collection.json'
import { buildOutgoingRequest, flattenRequests } from './collection'
import type { PostmanCollectionFile, StoredCollection } from './types'

const stored: StoredCollection = {
  id: 'fixture',
  name: 'Fixture',
  raw: fixture as PostmanCollectionFile,
  accessToken: 'collection-token',
}

const env = {
  'api-host': 'http://127.0.0.1:9876',
  'access-token': 'env-bearer',
  'client-id': 'cid',
  'client-secret': 'csec',
}

describe('flattenRequests', () => {
  it('lists request leaves', () => {
    const leaves = flattenRequests(stored.raw.item)
    expect(leaves.map((l) => l.name)).toEqual(['Echo', 'Bearer override', 'No auth'])
  })
})

describe('buildOutgoingRequest', () => {
  it('inherits collection oauth2 as bearer token', () => {
    const leaf = flattenRequests(stored.raw.item)[0]
    const req = buildOutgoingRequest(stored, leaf, env)
    expect(req.headers.Authorization).toBe('Bearer collection-token')
    expect(req.url).toBe('http://127.0.0.1:9876/echo')
    expect(req.body).toContain('from-collection')
  })

  it('uses per-request bearer token', () => {
    const leaf = flattenRequests(stored.raw.item)[1]
    const req = buildOutgoingRequest(stored, leaf, env)
    expect(req.headers.Authorization).toBe('Bearer env-bearer')
  })

  it('honors noauth', () => {
    const leaf = flattenRequests(stored.raw.item)[2]
    const req = buildOutgoingRequest(stored, leaf, env)
    expect(req.headers.Authorization).toBeUndefined()
  })

  it('attaches mTLS file paths when the environment sets both', () => {
    const leaf = flattenRequests(stored.raw.item)[0]
    const req = buildOutgoingRequest(stored, leaf, {
      ...env,
      'mtls-cert': '~/certs/client.pem',
      'mtls-key': '~/certs/client.key',
    })
    expect(req.clientCert).toEqual({
      certPath: '~/certs/client.pem',
      keyPath: '~/certs/client.key',
    })
  })
})