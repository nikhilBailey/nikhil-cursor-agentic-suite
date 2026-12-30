export type AuthorizationGrant = 'client_credentials' | 'authorization_code'
export type ClientAuthentication = 'header' | 'body'

export interface AuthorizationFields {
  name: string
  grant: AuthorizationGrant
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope: string
  clientAuthentication: ClientAuthentication
  authorizeUrl: string
  redirectUri: string
  /** When set, Authorize stores the access token in this environment variable. */
  tokenEnvKey: string
}

export interface StoredAuthorization extends AuthorizationFields {
  id: string
  sourceFile: string
}

const SOURCE_FILE_RE =
  /^authorizations\/([a-z0-9]+(?:-[a-z0-9]+)*)\.authorization\.yaml$/

export function blankAuthorizationFields(): AuthorizationFields {
  return {
    name: '',
    grant: 'client_credentials',
    tokenUrl: '',
    clientId: '',
    clientSecret: '',
    scope: '',
    clientAuthentication: 'header',
    authorizeUrl: '',
    redirectUri: '',
    tokenEnvKey: '',
  }
}

export function authorizationFieldsEqual(
  saved: AuthorizationFields,
  draft: AuthorizationFields,
): boolean {
  return (
    saved.name === draft.name &&
    saved.grant === draft.grant &&
    saved.tokenUrl === draft.tokenUrl &&
    saved.clientId === draft.clientId &&
    saved.clientSecret === draft.clientSecret &&
    saved.scope === draft.scope &&
    saved.clientAuthentication === draft.clientAuthentication &&
    saved.authorizeUrl === draft.authorizeUrl &&
    saved.redirectUri === draft.redirectUri &&
    saved.tokenEnvKey === draft.tokenEnvKey
  )
}

export function normalizedAuthorizationFields(
  fields: AuthorizationFields,
): AuthorizationFields {
  return {
    name: fields.name.trim(),
    grant: fields.grant,
    tokenUrl: fields.tokenUrl.trim(),
    clientId: fields.clientId.trim(),
    clientSecret: fields.clientSecret.trim(),
    scope: fields.scope.trim(),
    clientAuthentication: fields.clientAuthentication,
    authorizeUrl: fields.authorizeUrl.trim(),
    redirectUri: fields.redirectUri.trim(),
    tokenEnvKey: fields.tokenEnvKey.trim(),
  }
}

export function isAuthorizationGrant(value: string): value is AuthorizationGrant {
  return value === 'client_credentials' || value === 'authorization_code'
}

export function isClientAuthentication(value: string): value is ClientAuthentication {
  return value === 'header' || value === 'body'
}

export function authorizationSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug) throw new Error('Name needs a letter or number.')
  return slug
}

export function authorizationYamlPath(name: string): string {
  return `authorizations/${authorizationSlug(name)}.authorization.yaml`
}

export interface AuthorizationCatalogEntry {
  name: string
  sourceFile: string
}

/** Block create/rename when another saved file would use the same slug path. */
export function authorizationSaveConflict(
  name: string,
  catalog: AuthorizationCatalogEntry[],
  editingSourceFile?: string | null,
): string | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  let targetFile: string
  try {
    targetFile = authorizationYamlPath(trimmed)
  } catch {
    return null
  }
  const normalizedTarget = targetFile.replaceAll('\\', '/')
  for (const entry of catalog) {
    const entryFile = entry.sourceFile.replaceAll('\\', '/')
    if (editingSourceFile && entryFile === editingSourceFile.replaceAll('\\', '/')) {
      continue
    }
    if (entryFile === normalizedTarget) {
      return `An authorization named ${entry.name} already exists. Select it on the Authorize tab instead of creating another.`
    }
  }
  return null
}

export function findAuthorizationByYamlPath(
  name: string,
  catalog: AuthorizationCatalogEntry[],
): AuthorizationCatalogEntry | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  let targetFile: string
  try {
    targetFile = authorizationYamlPath(trimmed)
  } catch {
    return null
  }
  const normalizedTarget = targetFile.replaceAll('\\', '/')
  return catalog.find((entry) => entry.sourceFile.replaceAll('\\', '/') === normalizedTarget) ?? null
}

export function authorizationSourceSlug(sourceFile: string): string {
  const match = sourceFile.replaceAll('\\', '/').match(SOURCE_FILE_RE)
  if (!match?.[1]) throw new Error('Authorization file is not in authorizations.')
  return match[1]
}

export function authorizationSecretPath(sourceFile: string): string {
  return `sensitive/authorizations/${authorizationSourceSlug(sourceFile)}.client-secret`
}

export function authorizationIdForSource(sourceFile: string): string {
  return `authorization:${authorizationSourceSlug(sourceFile)}`
}
