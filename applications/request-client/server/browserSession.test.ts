import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearBrowserSession, signInSessionDir } from './browserSession.ts'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fsp.rm(dir, { recursive: true, force: true })))
})

describe('clearBrowserSession', () => {
  it('deletes a sign-in profile and leaves other directories alone', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'request-client-session-'))
    dirs.push(dir)
    const other = await fsp.mkdtemp(path.join(os.tmpdir(), 'request-client-other-'))
    dirs.push(other)
    await fsp.writeFile(path.join(dir, 'request-client-session.json'), '{}\n')
    await fsp.writeFile(path.join(dir, 'Cookies'), 'session')
    await fsp.writeFile(path.join(other, 'Cookies'), 'keep')

    await clearBrowserSession(dir)

    await expect(fsp.access(dir)).rejects.toThrow()
    expect(await fsp.readFile(path.join(other, 'Cookies'), 'utf8')).toBe('keep')
  })

  it('does nothing when the directory is not a sign-in profile', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'request-client-plain-'))
    dirs.push(dir)
    await fsp.writeFile(path.join(dir, 'Cookies'), 'keep')

    await clearBrowserSession(dir)

    expect(await fsp.readFile(path.join(dir, 'Cookies'), 'utf8')).toBe('keep')
  })
})

describe('signInSessionDir', () => {
  it('stays inside the app data directory', () => {
    const dir = signInSessionDir()
    expect(dir).toContain(`${path.sep}.request-client${path.sep}browser-session`)
    expect(dir).not.toContain(`${path.sep}Library${path.sep}`)
  })
})
