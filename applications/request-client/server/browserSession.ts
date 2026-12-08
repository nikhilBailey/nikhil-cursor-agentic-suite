import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

const MARKER = 'request-client-session.json'

export function signInSessionDir(): string {
  return path.join(process.cwd(), '.request-client', 'browser-session')
}

export function findChromium(): string | null {
  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
        ]
      : process.platform === 'win32'
        ? [
            path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
          ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

export async function openSignInBrowser(url: string, dir = signInSessionDir()): Promise<void> {
  const binary = findChromium()
  if (!binary) {
    throw new Error(
      'Install Google Chrome, Microsoft Edge, Chromium, or Brave to sign in. Request Client keeps that sign-in session separate so Clear cookies can end it.',
    )
  }
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, MARKER), '{"purpose":"oauth-sign-in"}\n', 'utf8')
  const child = spawn(
    binary,
    [
      `--user-data-dir=${dir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      url,
    ],
    { detached: true, stdio: 'ignore' },
  )
  child.on('error', () => {})
  child.unref()
}

export async function clearBrowserSession(dir = signInSessionDir()): Promise<void> {
  const resolved = path.resolve(dir)
  const root = path.parse(resolved).root
  if (resolved === root) {
    throw new Error('Refusing to clear that directory.')
  }
  try {
    await fsp.access(path.join(resolved, MARKER))
  } catch {
    return
  }
  await stopSessionBrowser(resolved)
  await fsp.rm(resolved, { recursive: true, force: true })
}

function stopSessionBrowser(dir: string): Promise<void> {
  if (process.platform === 'win32') return Promise.resolve()
  return new Promise((resolve) => {
    execFile('pkill', ['-f', `--user-data-dir=${dir}`], () => resolve())
  })
}
