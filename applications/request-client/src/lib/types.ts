export type PostmanAuthType = 'oauth2' | 'bearer' | 'basic' | 'noauth' | 'apikey' | 'inherit'

export interface PostmanKeyValue {
  key: string
  value: string
  type?: string
  disabled?: boolean
  description?: string
}

export interface PostmanUrl {
  raw?: string
  protocol?: string
  host?: string[]
  port?: string
  path?: string[]
  query?: PostmanKeyValue[]
}

export interface PostmanBody {
  mode?: 'raw' | 'urlencoded' | 'formdata' | 'graphql' | 'file'
  raw?: string
  urlencoded?: PostmanKeyValue[]
  formdata?: PostmanKeyValue[]
  graphql?: { query?: string; variables?: string }
  options?: { raw?: { language?: string } }
}

export interface PostmanAuth {
  type: PostmanAuthType
  oauth2?: PostmanKeyValue[]
  bearer?: PostmanKeyValue[]
  basic?: PostmanKeyValue[]
  apikey?: PostmanKeyValue[]
}

export interface PostmanRequest {
  method?: string
  header?: PostmanKeyValue[]
  body?: PostmanBody
  url?: string | PostmanUrl
  auth?: PostmanAuth
  description?: string
  /** When false, do not present the environment mTLS client certificate on this request. */
  mtls?: boolean
}

export interface PostmanEvent {
  listen: 'prerequest' | 'test'
  script?: { type?: string; exec?: string[] | string }
}

export interface PostmanItem {
  name: string
  item?: PostmanItem[]
  request?: PostmanRequest
  auth?: PostmanAuth
  event?: PostmanEvent[]
  description?: string
  sourceFile?: string
}

export interface PostmanCollectionFile {
  info: { name: string; _postman_id?: string; schema?: string; description?: string }
  item: PostmanItem[]
  auth?: PostmanAuth
  variable?: PostmanKeyValue[]
  event?: PostmanEvent[]
}

export interface PostmanEnvironmentFile {
  id?: string
  name: string
  values: Array<{
    key: string
    value: string
    type?: string
    enabled?: boolean
  }>
}

export interface StoredCollection {
  id: string
  name: string
  raw: PostmanCollectionFile
  accessToken?: string
}

export interface StoredEnvironment {
  id: string
  name: string
  variables: Record<string, string>
}

export interface RequestLeaf {
  id: string
  name: string
  path: string[]
  item: PostmanItem
}

export interface OutgoingRequest {
  method: string
  url: string
  headers: Record<string, string>
  body: string | null
  clientCert?: {
    certPath: string
    keyPath: string
  }
}

export interface ProxyResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
  elapsedMs: number
}

export interface ScriptRunResult {
  tests: Array<{ name: string; passed: boolean; error?: string }>
  envPatches: Record<string, string>
}

/** Snapshot of one Send action. */
export interface SentRequestRecord {
  sentAt: number
  requestName: string
  collectionName: string
  environmentName: string
  outgoing: OutgoingRequest
  response: ProxyResponse | null
  sendError: string | null
  scriptResult: ScriptRunResult | null
}
