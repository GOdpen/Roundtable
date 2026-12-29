import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import electron from 'electron'
import './icon.mjs'

const server = await createServer({ server: { host: '127.0.0.1' } })
await server.listen()
const url = server.resolvedUrls.local[0]
const env = { ...process.env, ROUND_TABLE_DEV_URL: url }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.'], { stdio: 'inherit', env, windowsHide: true })
child.once('exit', async code => { await server.close(); process.exitCode = code ?? 1 })
process.once('SIGINT', () => child.kill())
