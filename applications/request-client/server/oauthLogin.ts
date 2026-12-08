import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import type { Connect } from 'vite'
import { clearBrowserSession, openSignInBrowser } from './browserSession.ts'
import {
  authorizationCodeTokenBody,
  buildAuthorizeUrl,
  extractAccessToken,
  type AuthorizationCodeSettings,
} from '../src/lib/oauth.ts'

const LOGIN_TIMEOUT_MS = 3 * 60 * 1000

export function assertLoopbackRedirect(redirectUri: string): URL {
  let url: URL
  try {
    url = new URL(redirectUri)
  } catch {
    throw new Error('redirect_uri is not a valid URL.')
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.protocol !== 'http:' || !loopback || !url.port) {
    throw new Error(
      'Browser sign-in returns the code to Request Client only when redirect_uri is http://127.0.0.1:<port>/... or http://localhost:<port>/.... The OAuth client registration must allow that exact redirect URI.',
    )
  }
  return url
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

function html(message: string): string {
  const safe = message
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return `<!doctype html><html><body><p>${safe}</p></body></html>`
}

let active: http.Server | null = null

function closeActive() {
  const server = active
  active = null
  if (!server) return
  server.closeAllConnections?.()
  server.close()
}

async function exchangeCode(
  settings: AuthorizationCodeSettings,
  code: string,
  verifier: string,
): Promise<string> {
  const response = await fetch(settings.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: authorizationCodeTokenBody(settings, code, verifier),
  })
  const body = await response.text()
  const token = extractAccessToken(body)
  if (!response.ok || !token) {
    throw new Error(
      token
        ? `Token request failed (${response.status})`
        : `Token response did not include access_token: ${body}`,
    )
  }
  return token
}

function readBody(req: Connect.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export function createOAuthLoginMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const path = req.url?.split('?')[0]
    if (path === '/api/oauth/clear-session' && req.method === 'POST') {
      void clearBrowserSession()
        .then(() => {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ cleared: true }))
        })
        .catch((error: unknown) => {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Could not clear cookies' }))
        })
      return
    }
    if (path !== '/api/oauth/authorization-code' || req.method !== 'POST') {
      next()
      return
    }

    void (async () => {
      try {
        const settings = JSON.parse(await readBody(req)) as AuthorizationCodeSettings
        if (!settings.authorizeUrl || !settings.tokenUrl || !settings.clientId || !settings.redirectUri) {
          throw new Error('Browser sign-in needs an authorize URL, token URL, client id, and redirect URI.')
        }
        const redirect = assertLoopbackRedirect(settings.redirectUri)
        const accessToken = await signIn(settings, redirect)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ accessToken }))
      } catch (error) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Sign-in failed' }))
      }
    })()
  }
}

function signIn(settings: AuthorizationCodeSettings, redirect: URL): Promise<string> {
  closeActive()
  const { verifier, challenge } = pkce()
  const state = randomBytes(16).toString('base64url')
  const authorizeUrl = buildAuthorizeUrl(settings, state, challenge)
  const callbackPath = redirect.pathname || '/'

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error: Error | null, token?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      closeActive()
      if (error) reject(error)
      else resolve(token ?? '')
    }

    const timer = setTimeout(() => {
      finish(new Error('Sign-in timed out before the browser returned.'))
    }, LOGIN_TIMEOUT_MS)

    const server = http.createServer((request, response) => {
      const incoming = new URL(request.url ?? '/', settings.redirectUri)
      if (incoming.pathname !== callbackPath) {
        response.statusCode = 404
        response.end(html('Not found.'))
        return
      }
      const returnedState = incoming.searchParams.get('state')
      const oauthError = incoming.searchParams.get('error')
      const code = incoming.searchParams.get('code')
      if (returnedState !== state) {
        response.statusCode = 400
        response.end(html('Sign-in state did not match. Close this window and try Authorize again.'))
        finish(new Error('Sign-in state did not match.'))
        return
      }
      if (oauthError) {
        const description = incoming.searchParams.get('error_description') || oauthError
        response.statusCode = 400
        response.end(html(`Sign-in was rejected: ${description}`))
        finish(new Error(description))
        return
      }
      if (!code) {
        response.statusCode = 400
        response.end(html('Sign-in did not return a code.'))
        finish(new Error('Sign-in did not return a code.'))
        return
      }
      void exchangeCode(settings, code, verifier)
        .then((token) => {
          response.statusCode = 200
          response.setHeader('Content-Type', 'text/html')
          response.end(html('Signed in. You can close this window and return to Request Client.'))
          finish(null, token)
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : 'Token exchange failed'
          response.statusCode = 400
          response.end(html(message))
          finish(error instanceof Error ? error : new Error(message))
        })
    })

    active = server
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        finish(new Error(`Port ${redirect.port} is already in use. Stop whatever is listening there and sign in again.`))
        return
      }
      finish(error)
    })
    server.listen({ port: Number(redirect.port), host: '::', ipv6Only: false }, () => {
      void openSignInBrowser(authorizeUrl).catch((error: unknown) => {
        finish(error instanceof Error ? error : new Error('Could not open the sign-in browser.'))
      })
    })
  })
}
