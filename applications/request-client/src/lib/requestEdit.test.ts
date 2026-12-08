import { describe, expect, it } from 'vitest'
import { headersForSend, headersToText, parseHeaderText } from './requestEdit'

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
