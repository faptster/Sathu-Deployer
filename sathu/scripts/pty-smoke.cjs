// Phase 0 check: node-pty must load inside Electron and drive Git Bash.
const { app } = require('electron')
const { execFileSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { join, resolve } = require('node:path')

function findBash() {
  // `git --exec-path` is <root>/<mingw64|ucrt64>/libexec/git-core
  const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
  const bash = join(resolve(execPath, '../../..'), 'bin', 'bash.exe')
  if (!existsSync(bash)) throw new Error(`bash.exe not found at ${bash}`)
  return bash
}

function finish(code, message) {
  console.log(message)
  app.exit(code)
}

app.whenReady().then(() => {
  try {
    const pty = require('node-pty')
    const bash = findBash()
    console.log(`electron ${process.versions.electron}, node ${process.versions.node}, bash ${bash}`)
    const term = pty.spawn(bash, ['--login', '-i'], {
      name: 'xterm-256color', cols: 80, rows: 24, cwd: app.getPath('home'), env: process.env
    })
    let out = ''
    let typed = false
    const timer = setTimeout(() => finish(1, `FAIL: timeout\n${JSON.stringify(out)}`), 30000)
    term.onData((d) => {
      out += d
      if (!typed && out.includes('$ ')) {
        typed = true
        // The sum is computed by bash, so echoed keystrokes alone cannot pass the check.
        term.write('echo ok; echo "sum=$((40+2)) สาธุ"\r')
      }
      if (out.includes('sum=42 สาธุ')) term.write('exit\r')
    })
    term.onExit(({ exitCode }) => {
      clearTimeout(timer)
      const pass = out.includes('sum=42 สาธุ')
      finish(pass ? 0 : 1, `${pass ? 'PASS' : 'FAIL'}: bash exit ${exitCode}\n${JSON.stringify(out)}`)
    })
  } catch (err) {
    finish(1, `FAIL: ${err.stack}`)
  }
})
