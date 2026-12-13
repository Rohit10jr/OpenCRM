/** The realtime socket. Runs after a record screen has subscribed. */
export async function run(ctx) {
  const { step, sockets } = ctx

  console.log('realtime')
  await step('the socket opens against the real server', async () => {
    // The record screen subscribes, so by now a socket should have been created. Give the
    // handshake a moment; it is the only step here that races the page.
    await new Promise((r) => setTimeout(r, 3000))
    if (!sockets.created.length) throw new Error('no WebSocket was ever created')
    console.log(`        opened ${sockets.created[0].replace(/token=[^&]+/, 'token=…')}`)
    if (!sockets.accepted.includes(101)) {
      throw new Error(
        `handshake not accepted (statuses seen: ${sockets.accepted.join(', ') || 'none'})`,
      )
    }
  })
}
