import { createServer } from 'vite'

// Only signal readiness after this process has bound the expected port.
const server = await createServer({
  mode: 'workspace',
  server: { host: '127.0.0.1', port: 5180, strictPort: true, cors: false },
  logLevel: 'silent',
})
process.once('disconnect', () => void server.close())
await server.listen()
process.send(server.config.base)
