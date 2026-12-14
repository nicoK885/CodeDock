import { expect, it } from 'vitest'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

it('keeps serving an intact release during rebuilds, swaps whole manifests and preserves in-flight asset requests', async () => {
  const temp = resolve(tmpdir())
  const sandbox = await mkdtemp(join(temp, 'codedock-release-test-'))
  if (dirname(sandbox) !== temp || !basename(sandbox).startsWith('codedock-release-test-'))
    throw new Error('Unexpected test directory')
  const output = join(sandbox, 'dist')
  const scriptDir = join(sandbox, 'scripts')
  const source = fileURLToPath(new URL('../scripts/', import.meta.url))
  const publish = () =>
    promisify(execFile)(process.execPath, [join(scriptDir, 'precache.mjs')], { windowsHide: true })
  try {
    await mkdir(scriptDir)
    await mkdir(join(output, 'assets'), { recursive: true })
    for (const script of ['serve.mjs', 'precache.mjs', 'worker.template.js'])
      await cp(join(source, script), join(scriptDir, script))
    for (const file of ['icon-192.png', 'icon-512.png', 'decoder.wasm', 'NOTICES.txt'])
      await writeFile(join(output, file), 'static')
    await writeFile(
      join(output, 'manifest.webmanifest'),
      JSON.stringify({
        start_url: '/',
        icons: [{ src: '/icon-192.png' }, { src: '/icon-512.png' }],
      }),
    )
    await writeFile(join(output, 'assets', 'build-a.js'), 'first-js')
    await writeFile(join(output, 'index.html'), 'build-a')
    await publish()
    const server = spawn(process.execPath, [join(scriptDir, 'serve.mjs')], {
      env: { ...process.env, CODEDOCK_PORT: '0' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const exit = once(server, 'exit')
    try {
      const [line] = await Promise.race([
        once(server.stdout, 'data'),
        exit.then(() => {
          throw new Error('Test server exited')
        }),
      ])
      const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(String(line))?.[0]
      if (!origin) throw new Error('No test port')
      expect((await fetch(origin + '/NOTICES.txt')).headers.get('Content-Type')).toBe(
        'text/plain; charset=utf-8',
      )
      expect(await (await fetch(origin)).text()).toBe('build-a')
      await rm(join(output, '.codedock-release.json'))
      await rm(join(output, 'assets', 'build-a.js'))
      await writeFile(join(output, 'assets', 'build-b.js'), 'second-js')
      await writeFile(
        join(output, 'index.html'),
        '<script type="module" src="/assets/missing.js"></script>',
      )
      await expect(publish()).rejects.toThrow('Offline launch resource is missing')
      expect(await (await fetch(origin)).text()).toBe('build-a')
      await writeFile(join(output, 'index.html'), 'build-b')
      expect((await fetch(origin + '/NOTICES.txt')).headers.get('Content-Type')).toBe(
        'text/plain; charset=utf-8',
      )
      expect(await (await fetch(origin)).text()).toBe('build-a')
      expect(await (await fetch(origin + '/assets/build-a.js')).text()).toBe('first-js')
      await publish()
      expect(await (await fetch(origin)).text()).toBe('build-b')
      expect(await (await fetch(origin + '/assets/build-b.js')).text()).toBe('second-js')
      expect(await (await fetch(origin + '/assets/build-a.js')).text()).toBe('first-js')
      expect((await fetch(origin + '/.codedock-release.json')).status).toBe(404)
      expect((await fetch(origin, { method: 'POST' })).status).toBe(405)
      await writeFile(join(output, 'index.html'), 'interrupted-build')
      await writeFile(
        join(output, '.codedock-release.json'),
        '[{"path":"/index.html","integrity":"incorrect"}]',
      )
      expect(await (await fetch(origin)).text()).toBe('build-b')
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        server.kill()
        await exit
      }
    }
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})
