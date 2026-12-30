import { describe, expect, it } from 'vitest'
import { authorizationGatewayErrorHint } from './supportApiErrors'
import type { OutgoingRequest, ProxyResponse } from './types'

const outgoing: OutgoingRequest = {
  method: 'GET',
  url: 'https://api.example.com/resources/user%40example.com',
  headers: { Authorization: 'Bearer eyJ.header.sig' },
  body: null,
}

const gatewayParseBody = JSON.stringify({
  message:
    "Invalid key=value pair (missing equal-sign) in Authorization header (hashed with SHA-256 and encoded with Base64): 'abc='.",
})

function response(body: string, status = 403): ProxyResponse {
  return {
    status,
    statusText: 'Forbidden',
    headers: {},
    body,
    elapsedMs: 1,
  }
}

describe('authorizationGatewayErrorHint', () => {
  it('explains a gateway SigV4 parse when Bearer was sent correctly', () => {
    const hint = authorizationGatewayErrorHint(response(gatewayParseBody), outgoing)
    expect(hint).toMatch(/already sent Authorization: Bearer/)
    expect(hint).toMatch(/token authorizer/)
  })

  it('suggests colon syntax when Authorization header lacks Bearer', () => {
    const hint = authorizationGatewayErrorHint(response(gatewayParseBody), {
      ...outgoing,
      headers: {},
    })
    expect(hint).toMatch(/Authorization: Bearer/)
    expect(hint).toMatch(/colon/)
  })

  it('returns null when the body is not a gateway authorization parse error', () => {
    expect(authorizationGatewayErrorHint(response('{"message":"denied"}'), outgoing)).toBeNull()
    expect(authorizationGatewayErrorHint(response('not-json'), outgoing)).toBeNull()
    expect(authorizationGatewayErrorHint(null, outgoing)).toBeNull()
  })
})
