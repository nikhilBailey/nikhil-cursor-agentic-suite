import type { OutgoingRequest, ProxyResponse } from './types'
import { authorizationHeaderValue } from './collection'

const GATEWAY_AUTH_PARSE_RE =
  /Invalid key=value pair \(missing equal-sign\) in Authorization header/i

/** Explain API Gateway SigV4 parse errors when a bearer token was sent. */
export function authorizationGatewayErrorHint(
  response: ProxyResponse | null,
  outgoing: OutgoingRequest | null,
): string | null {
  if (!response?.body || !outgoing) return null
  let message = ''
  try {
    const body = JSON.parse(response.body) as { message?: string }
    message = body.message ?? ''
  } catch {
    return null
  }
  if (!GATEWAY_AUTH_PARSE_RE.test(message)) return null

  const authorization = authorizationHeaderValue(outgoing.headers) ?? ''
  const usedBearerScheme = /^Bearer\s+\S/.test(authorization)
  if (!usedBearerScheme) {
    return (
      'Use an HTTP Authorization header in the form Authorization: Bearer <token> ' +
      '(name, colon, space, Bearer, space, token). A line like Authorization Bearer <token> without ' +
      'a colon is not valid and clients will send a header named "Authorization Bearer" instead.'
    )
  }

  return (
    'The outgoing request already sent Authorization: Bearer <token>. The gateway treated that ' +
    'value like AWS SigV4 credentials, which usually means this route is not wired to a token authorizer yet.'
  )
}
