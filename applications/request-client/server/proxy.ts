import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import type { Connect } from 'vite'
import type { OutgoingRequest, ProxyResponse } from '../src/lib/types.ts'

function expandHome(filePath: string): string {
  const trimmed = filePath.trim()
  if (trimmed === '~') return os.homedir()
  if (trimmed.startsWith('~/')) return path.join(os.homedir(), trimmed.slice(2))
  return trimmed
}

function readClientMaterial(filePath: string, label: string): Buffer {
  const resolved = path.resolve(expandHome(filePath))
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} file not found: ${resolved}`)
  }
  return fs.readFileSync(resolved)
}

function clientAgent(request: OutgoingRequest, protocol: string): https.Agent | undefined {
  if (protocol !== 'https:' || !request.clientCert) return undefined
  return new https.Agent({
    cert: readClientMaterial(request.clientCert.certPath, 'mTLS certificate'),
    key: readClientMaterial(request.clientCert.keyPath, 'mTLS private key'),
  })
}

function readBody(req: Connect.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function isAllowedUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function forwardRequest(
  request: OutgoingRequest,
): Promise<ProxyResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(request.url)
    const lib = parsed.protocol === 'https:' ? https : http
    const start = Date.now()

    const agent = clientAgent(request, parsed.protocol)
    const req = lib.request(
      parsed,
      {
        method: request.method,
        headers: request.headers,
        ...(agent ? { agent } : {}),
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8')
          const headers: Record<string, string> = {}
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue
            headers[k] = Array.isArray(v) ? v.join(', ') : String(v)
          }
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers,
            body,
            elapsedMs: Date.now() - start,
          })
        })
      },
    )

    req.on('error', reject)
    if (request.body) req.write(request.body)
    req.end()
  })
}

export function createProxyMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (req.url !== '/api/proxy' || req.method !== 'POST') {
      next()
      return
    }

    void (async () => {
      try {
        const raw = await readBody(req)
        const payload = JSON.parse(raw) as OutgoingRequest
        if (!payload.url || !isAllowedUrl(payload.url)) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Only http(s) URLs are allowed' }))
          return
        }
        const result = await forwardRequest(payload)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result))
      } catch (e) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            error: e instanceof Error ? e.message : 'Proxy failed',
          }),
        )
      }
    })()
  }
}