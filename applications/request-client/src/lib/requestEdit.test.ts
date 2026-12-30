import { describe, expect, it } from 'vitest'
import { headersForSend, headersToText, outgoingFromEditor, parseHeaderText } from './requestEdit'

describe('request header text', () => {
  it('round-trips header lines', () => {
    const headers = { Accept: 'application/json', Authorization: 'Bearer token' }
    expect(parseHeaderText(headersToText(headers))).toEqual(headers)
  })

  it('skips blank lines and trims the name and value', () => {
    expect(parseHeaderText('\nContent-Type: application/json\n\n')).toEqual({
      'Content-Type': 'application/json',
    })
  })

  it('keeps the authorized bearer token when the header box does not list it', () => {
    expect(
      headersForSend(
        {
          Authorization: 'Bearer collection-token',
          'Content-Type': 'application/json',
        },
        { 'Content-Type': 'application/json' },
      ),
    ).toEqual({
      Authorization: 'Bearer collection-token',
      'Content-Type': 'application/json',
    })
  })

  it('rejects a line without a colon', () => {
    expect(() => parseHeaderText('not a header')).toThrow(/Name: value/)
  })
})

describe('outgoingFromEditor', () => {
  it('fills editor header and body variables and keeps auth headers', () => {
    const sent = outgoingFromEditor(
      {
        method: 'POST',
        url: 'https://example.test/accounts/acct',
        headers: {
          Authorization: 'Bearer collection-token',
          Accept: 'application/json',
        },
        body: '{"email":"old"}',
      },
      {
        method: 'POST',
        url: 'https://example.test/accounts/acct',
        headersText: 'Accept: application/json\nX-Email: {{user-email}}',
        body: '{"email":"{{user-email}}"}',
      },
      (value) => value.replaceAll('{{user-email}}', 'a@b.test'),
    )
    expect(sent.method).toBe('POST')
    expect(sent.url).toBe('https://example.test/accounts/acct')
    expect(sent.headers).toEqual({
      Authorization: 'Bearer collection-token',
      Accept: 'application/json',
      'X-Email': 'a@b.test',
    })
    expect(sent.body).toBe('{"email":"a@b.test"}')
  })

  it('maps an empty substituted body to null', () => {
    const sent = outgoingFromEditor(
      {
        method: 'GET',
        url: 'https://example.test/',
        headers: {},
        body: 'old',
      },
      { method: 'GET', url: 'https://example.test/', headersText: '', body: '' },
      () => '',
    )
    expect(sent.body).toBeNull()
  })

  it('substitutes URL templates at send time', () => {
    const sent = outgoingFromEditor(
      {
        method: 'GET',
        url: 'https://stale.example/',
        headers: {},
        body: null,
      },
      {
        method: 'GET',
        url: 'https://{{api-host}}/path',
        headersText: '',
        body: '',
      },
      (value) => value.replaceAll('{{api-host}}', 'api.example.test'),
    )
    expect(sent.url).toBe('https://api.example.test/path')
  })
})
