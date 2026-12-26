import { createBridge } from './server.js'

const server = createBridge({ database: 'studio.sqlite', concurrency: Number(process.env.QUEUE_CONCURRENCY ?? 2) })
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1', () => {
  const address = server.address()
  if (address && typeof address !== 'string') console.log(`Bridge listening on http://127.0.0.1:${address.port}`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { server.close(); server.closeAllConnections() })
}
