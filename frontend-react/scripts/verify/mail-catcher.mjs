/**
 * A mail catcher: the smallest SMTP server Django's SMTP backend can send through, on
 * 127.0.0.1, appending every message it receives to a mail log in the format `mail.mjs` reads
 * (the message, then a line of 79 dashes, as Django's console backend writes it).
 *
 * The `passwords` group needs the emails backend_v2 sends, and backend_v2 sends nothing when it
 * has no outgoing account (no `EMAIL_HOST`, no saved Email Account). Unless `--mail-log` names
 * where its emails are printed, the group points a temporary Email Account at this catcher for
 * the length of the run (`docs/react/DEVIATIONS.md` entry 9). No authentication, no TLS,
 * nothing relayed. Each message is written after a line naming its envelope's recipients
 * (`X-Verify-Envelope-To`), where a Bcc address is the only trace of it.
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { ENVELOPE_HEADER, MAIL_SEPARATOR } from './mail.mjs'

export async function startMailCatcher(logFile) {
  writeFileSync(logFile, '')
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8')
    let buffer = ''
    let inData = false
    let data = []
    let envelope = []
    const reply = (line) => socket.write(`${line}\r\n`)
    reply('220 verify-mail-catcher ESMTP')

    socket.on('data', (chunk) => {
      buffer += chunk
      let end
      while ((end = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (inData) {
          if (line === '.') {
            inData = false
            appendFileSync(logFile, `${ENVELOPE_HEADER}: ${envelope.join(', ')}\n${data.join('\n')}\n${MAIL_SEPARATOR}\n`)
            data = []
            envelope = []
            reply('250 OK: queued')
          } else {
            // RFC 5321 §4.5.2: a leading dot was doubled by the sender.
            data.push(line.startsWith('..') ? line.slice(1) : line)
          }
          continue
        }
        const verb = line.slice(0, 4).toUpperCase()
        if (verb === 'EHLO') {
          reply('250-verify-mail-catcher')
          reply('250 8BITMIME')
        } else if (verb === 'RCPT') {
          const address = /<([^>]*)>/.exec(line)
          if (address) envelope.push(address[1])
          reply('250 OK')
        } else if (verb === 'MAIL' || verb === 'RSET') {
          envelope = []
          reply('250 OK')
        } else if (verb === 'HELO' || verb === 'NOOP') {
          reply('250 OK')
        } else if (verb === 'DATA') {
          inData = true
          reply('354 End data with <CR><LF>.<CR><LF>')
        } else if (verb === 'QUIT') {
          reply('221 Bye')
          socket.end()
        } else {
          reply('502 Command not implemented')
        }
      }
    })
    socket.on('error', () => {})
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
