// Checks that a built squire-engine runs on a PC with no Python: copies its folder somewhere
// else, starts it there with a clean environment (no Python on PATH, no PYTHON* variables, only
// Windows' own folders), and asks it which Python it runs on and which DLLs it loaded. Fails if
// it doesn't answer, isn't the bundled (frozen) Python, or loaded anything from outside its own
// folder and Windows (Microsoft's C++ runtime counts as outside: a fresh Windows lacks it).
// Then it reads the stage 1-5 screenshot fixture end to end (--selftest) and checks the reads.
// First, a scan of every binary's imports: each C++ runtime DLL imported must be in the folder.
//
//   node scripts/engine/check-clean.mjs [<folder with squire-engine.exe>]
//
// Default folder: engine/dist/squire-engine. build-engine.mjs runs it after PyInstaller; point it
// at dist/win-unpacked/resources/engine to check what the installer ships.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function checkClean(folder) {
  const src = resolve(folder)
  if (!existsSync(join(src, 'squire-engine.exe'))) throw new Error(`No squire-engine.exe in ${src}`)
  // Every C++ runtime DLL any of its binaries imports must ship with it (engine/scripts/pe_imports.py):
  // this covers code paths the screenshot read below never touches.
  const scan = spawnSync(resolve('engine/.venv/Scripts/python.exe'), ['-I', resolve('engine/scripts/pe_imports.py'), src], { encoding: 'utf8' })
  const runtimeDlls = JSON.parse((scan.stdout ?? '').trim() || '{"missing":["(scan failed)"]}')
  if (scan.status !== 0 || runtimeDlls.missing.length)
    throw new Error(`engine clean-PC check failed: C++ runtime DLLs not bundled: ${runtimeDlls.missing.join(', ')} ${scan.stderr ?? ''}`)
  // A copy in a fresh temp folder: nothing near it (no engine/.venv, no repo) to fall back on.
  const tmp = mkdtempSync(join(tmpdir(), 'squire-engine-clean-'))
  try {
    cpSync(src, join(tmp, 'engine'), { recursive: true })
    const exe = join(tmp, 'engine', 'squire-engine.exe')
    const root = process.env.SystemRoot ?? 'C:\\Windows'
    const env = {
      SystemRoot: root,
      windir: root,
      SystemDrive: process.env.SystemDrive ?? 'C:',
      TEMP: tmp,
      TMP: tmp,
      PATH: [join(root, 'System32'), root, join(root, 'System32', 'Wbem')].join(';')
    }
    const r = spawnSync(exe, ['--assets', resolve('assets'), '--data', resolve('data')], {
      cwd: tmp,
      env,
      input: '{"id":1,"cmd":"hello"}\n{"id":2,"cmd":"detect"}\n{"id":3,"cmd":"quit"}\n',
      encoding: 'utf8',
      timeout: 90000
    })
    const replies = (r.stdout ?? '').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l))
    const hello = replies.find((m) => m.id === 1)?.result
    const detect = replies.find((m) => m.id === 2)
    const problems = []
    if (!hello?.icons) problems.push(`no answer to hello (exit ${r.status ?? r.error?.message}) ${r.stderr ?? ''}`)
    else {
      const rt = hello.runtime
      if (!rt?.frozen) problems.push('not running on the bundled Python')
      if (rt?.outside?.length) problems.push(`loaded from outside its folder and Windows:\n  ${rt.outside.join('\n  ')}`)
    }
    if (!detect || detect.error) problems.push(`detect failed: ${JSON.stringify(detect)}`)

    // A real read, end to end (numpy, OpenCV, Pillow), of the stage 1-5 screenshot fixture.
    const fixture = resolve('engine/tests/fixtures/stage-1-5-1440p')
    const expected = JSON.parse(readFileSync(`${fixture}.json`, 'utf8'))
    const t = spawnSync(exe, ['--assets', resolve('assets'), '--data', resolve('data'), '--selftest', `${fixture}.png`], {
      cwd: tmp,
      env,
      encoding: 'utf8',
      timeout: 90000
    })
    const line = (t.stdout ?? '').split('\n').find((l) => l.startsWith('{'))
    const self = line ? JSON.parse(line) : null
    if (!self) problems.push(`no answer to the screenshot read (exit ${t.status ?? t.error?.message}) ${t.stderr ?? ''}`)
    else {
      const got = self.reads
      if (got.hud.value !== true) problems.push(`screenshot read: not seen as a match: ${JSON.stringify(got.hud)}`)
      if (got.gold.value !== expected.gold) problems.push(`screenshot read: gold ${got.gold.value}, expected ${expected.gold}`)
      // Level, XP, health and round need both fonts in the build (Beaufort and Gill Sans).
      for (const key of ['level', 'xp', 'health', 'round']) {
        if (JSON.stringify(got[key].value) !== JSON.stringify(expected[key])) problems.push(`screenshot read: ${key} ${JSON.stringify(got[key].value)}, expected ${JSON.stringify(expected[key])}`)
      }
      const bench = got.bench.map((s) => s.value)
      if (JSON.stringify(bench) !== JSON.stringify(expected.bench)) problems.push(`screenshot read: bench ${bench.join()}`)
      // The champion model (onnxruntime + squire_engine/models): a missing one only reads None, so
      // check it really answers: the fixture's Kayn reads sure (85%).
      const named = got.units.filter((u) => u.champion?.certain).map((u) => u.champion.value)
      const why = got.units.find((u) => u.champion?.reason)?.champion.reason
      if (!named.includes('DA_Kayn19')) problems.push(`screenshot read: champions ${named.join() || 'none'}${why ? ` (${why})` : ''}, expected Kayn among them`)
      if (self.runtime.outside.length) problems.push(`screenshot read loaded from outside:\n  ${self.runtime.outside.join('\n  ')}`)
    }
    if (problems.length) throw new Error(`engine clean-PC check failed:\n${problems.join('\n')}`)
    return { icons: hello.icons, ...hello.runtime, dlls: Math.max(hello.runtime.dlls, self.runtime.dlls), home: undefined, path: env.PATH, ms: self.reads.ms, redist: runtimeDlls.needed }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const folder = process.argv[2] ?? 'engine/dist/squire-engine'
  try {
    const r = checkClean(folder)
    console.log(`engine clean-PC check passed: ${folder}`)
    console.log(`  bundled Python ${r.python}, ${r.dlls} DLLs loaded, none from outside its folder and Windows`)
    console.log(`  ${r.icons} item icons, detect answered, read the 1-5 screenshot (match, gold, level, XP, health, round, bench, champions) in ${r.ms} ms`)
    console.log(`  C++ runtime DLLs its binaries import, all bundled: ${r.redist.join(', ')}`)
    console.log(`  PATH was only: ${r.path}`)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
