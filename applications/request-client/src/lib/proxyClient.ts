import type { OutgoingRequest, ProxyResponse } from './types'

export async function sendThroughProxy(
  request: OutgoingRequest,
): Promise<ProxyResponse> {
  const res = await fetch('/api/proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `Proxy error ${res.status}`)
  }
  return (await res.json()) as ProxyResponse
}