import { describe, expect, it } from 'vitest'
import { decodeSamlRequest } from './samlDecode'

const REDIRECT_REQUEST =
  'fZHNboMwEITvPAXyHQxOmqQWEKFGlSKll/z00EtlwbZBwjb1miiPX9sVarn0aM9+szN2sb3LPr6BwU6rkuRpRmJQjW479VmSy/k52ZBtFRUoZD/werRXdYSvEdDGDlTIg1CS0SiuBXbIlZCA3Db8VL8cOEszPhhtdaN7EsV/IPY/JBDBWBfKU/tdSd6tW5oInyDZPCzyxWMDXnudsjsqzCKOsFdohbLuMmOrJGdJtj7na84YZ8s0W67e/OTOGXZK2EBfrR2QU4qoU7gLOfSQNlpSv5AaEL1E2oLUdGpDfQlvU09Jn7TCUYI5gbl1DVyOh1/brp25fkALJmwONk4eDODgDIBUzjO8N+Ohi6nmcEFnYvRznn9O9Q0='

describe('decodeSamlRequest', () => {
  it('inflates a base64 DEFLATE AuthnRequest', async () => {
    const result = await decodeSamlRequest(REDIRECT_REQUEST)
    expect(result.binding).toBe('HTTP-Redirect')
    expect(result.relayState).toBeNull()
    expect(result.fields).toEqual([
      { label: 'Message', value: 'AuthnRequest' },
      { label: 'ID', value: '_test-authn-853139ce' },
      { label: 'Issue instant', value: '2026-12-07T17:22:24.046Z' },
      { label: 'Issuer', value: 'id.example.com' },
      { label: 'Destination', value: 'https://sso.example.com/auth/realms/demo/protocol/saml' },
      {
        label: 'ACS URL',
        value: 'https://id.example.com/federation/saml/idpresponse',
      },
      { label: 'Version', value: '2.0' },
    ])
    expect(result.xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(result.xml).toMatch(/<saml2:Issuer>id\.example\.com<\/saml2:Issuer>/)
    expect(result.xml.split('\n').length).toBeGreaterThan(1)
  })

  it('reads SAMLRequest from a redirect URL and keeps plus signs', async () => {
    const url = `https://sso.example.com/auth/realms/demo/protocol/saml?SAMLRequest=${REDIRECT_REQUEST}&RelayState=demo`
    const result = await decodeSamlRequest(url)
    expect(result.binding).toBe('HTTP-Redirect')
    expect(result.relayState).toBe('demo')
    expect(result.fields.find((field) => field.label === 'Issuer')?.value).toBe('id.example.com')
    expect(result.fields.find((field) => field.label === 'RelayState')?.value).toBe('demo')
  })

  it('decodes a base64 POST binding', async () => {
    const xml =
      '<?xml version="1.0"?><samlp:AuthnRequest ID="_1" Version="2.0" Destination="https://idp.example/sso"><saml:Issuer>https://sp.example</saml:Issuer></samlp:AuthnRequest>'
    const result = await decodeSamlRequest(btoa(xml))
    expect(result.binding).toBe('HTTP-POST')
    expect(result.fields).toEqual([
      { label: 'Message', value: 'AuthnRequest' },
      { label: 'ID', value: '_1' },
      { label: 'Issuer', value: 'https://sp.example' },
      { label: 'Destination', value: 'https://idp.example/sso' },
      { label: 'Version', value: '2.0' },
    ])
  })

  it('pretty-prints XML that is already decoded', async () => {
    const xml =
      '<?xml version="1.0"?><samlp:AuthnRequest ID="_1" Version="2.0"><saml:Issuer>https://sp.example</saml:Issuer></samlp:AuthnRequest>'
    const result = await decodeSamlRequest(xml)
    expect(result.binding).toBe('XML')
    expect(result.xml).toBe(
      [
        '<?xml version="1.0"?>',
        '<samlp:AuthnRequest ID="_1" Version="2.0">',
        '  <saml:Issuer>https://sp.example</saml:Issuer>',
        '</samlp:AuthnRequest>',
      ].join('\n'),
    )
  })

  it('reads a SAMLRequest hidden input', async () => {
    const html = `<form><input type="hidden" name="SAMLRequest" value="${btoa('<samlp:AuthnRequest ID="_form" Version="2.0"><saml:Issuer>https://sp.example</saml:Issuer></samlp:AuthnRequest>')}"/><input type="hidden" name="RelayState" value="from-form"/></form>`
    const result = await decodeSamlRequest(html)
    expect(result.binding).toBe('HTTP-POST')
    expect(result.relayState).toBe('from-form')
    expect(result.fields.find((field) => field.label === 'ID')?.value).toBe('_form')
  })

  it('rejects values that are not SAML', async () => {
    await expect(decodeSamlRequest('not a saml request')).rejects.toThrow(/Could not decode/)
  })
})
