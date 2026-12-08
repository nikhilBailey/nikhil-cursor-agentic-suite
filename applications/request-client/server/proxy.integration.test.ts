import http from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { forwardRequest } from './proxy.ts'

let server: http.Server
let baseUrl: string

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/oauth/token' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ access_token: 'mock-token' }))
      return
    }
    if (req.url === '/echo' && req.method === 'POST') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ id: 'echo-1', received: JSON.parse(body) }))
      })
      return
    }
    res.statusCode = 404
    res.end()
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('no address')
  baseUrl = `http://127.0.0.1:${addr.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

describe('proxy forward', () => {
  it('fetches token and echoes body', async () => {
    const tokenRes = await forwardRequest({
      method: 'POST',
      url: `${baseUrl}/oauth/token`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    })
    expect(tokenRes.status).toBe(200)
    expect(JSON.parse(tokenRes.body).access_token).toBe('mock-token')

    const echoRes = await forwardRequest({
      method: 'POST',
      url: `${baseUrl}/echo`,
      headers: { 'Content-Type': 'application/json' },
      body: '{"hello":"world"}',
    })
    expect(echoRes.status).toBe(200)
    expect(JSON.parse(echoRes.body).received.hello).toBe('world')
  })
})