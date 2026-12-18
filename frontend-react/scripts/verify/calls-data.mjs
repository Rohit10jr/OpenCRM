/**
 * What the call groups (`realtime-call-panel`, `realtime-calling`) share: the backend shell's
 * snippets that publish an `exotel_call` event and make a call log without any provider, the
 * app's own socket watched through CDP, and the telephony routes answered inside the browser.
 *
 * No request may reach Exotel or Twilio (UNIT7 decision 6): the providers stay off, and the
 * browser's requests to `telephony/integrations/` and `telephony/exotel/calls/` are answered by
 * CDP `Fetch` before they leave the page. A socket's address carries the access token, so no URL
 * of a socket is ever kept or printed.
 */
import { existsSync, readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs'

/** Publishes `CP_MESSAGE` (JSON) as `exotel_call`, as `integrations/exotel.py` does. */
export const PUBLISH = `
import json, os
from core import realtime
ok = realtime.publish("exotel_call", json.loads(os.environ["CP_MESSAGE"]))
print("published" if ok else "dropped")
`

/** A call log named `CP_SID` from `CP_NUMBER`: `record_call` writes only the row. */
export const RECORD_CALL = `
import os
from integrations.calls import record_call
log, created = record_call(call_id=os.environ["CP_SID"], medium="Exotel", call_type="Incoming", status="Ringing", user="Guest", from_number=os.environ["CP_NUMBER"])
print(log.pk)
`

/** The provider switches as the shell reads them; the call groups run only on "False False True". */
export const FLAGS = 'from django.conf import settings; print(settings.ENABLE_EXOTEL, settings.ENABLE_TWILIO, settings.ENABLE_REALTIME)'

/**
 * The provider switches that differ from "False False True", named, or '' when all are as needed.
 * `flags` is the shell's answer to `FLAGS`.
 */
export function wrongFlags(flags) {
  const names = ['ENABLE_EXOTEL', 'ENABLE_TWILIO', 'ENABLE_REALTIME']
  const want = ['False', 'False', 'True']
  const read = String(flags).trim().split(/\s+/)
  if (read.length !== 3) return `ENABLE_EXOTEL, ENABLE_TWILIO, ENABLE_REALTIME read "${flags}", not "False False True"`
  return names
    .map((name, i) => (read[i] === want[i] ? null : `${name} is ${read[i]}, not ${want[i]}`))
    .filter(Boolean)
    .join('; ')
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function waitFor(predicate, timeout, what) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    const value = await predicate()
    if (value) return value
    await sleep(50)
  }
  throw new Error(`${what} did not happen within ${timeout} ms`)
}

/**
 * The app's `/ws/realtime` sockets on `page`, by request id, and the frames they receive. Answers
 * `liveSocket()` (the newest open one), `frames`, and `detach()`.
 */
export async function watchRealtimeSocket(page) {
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  await cdp.send('Page.enable')
  const ws = { ids: new Set(), opened: [], gone: new Set(), frames: [] }
  cdp.on('Network.webSocketCreated', ({ requestId, url }) => {
    if (url.includes('/ws/realtime')) ws.ids.add(requestId)
  })
  cdp.on('Network.webSocketHandshakeResponseReceived', ({ requestId, response }) => {
    if (ws.ids.has(requestId) && response.status === 101) ws.opened.push(requestId)
  })
  cdp.on('Network.webSocketClosed', ({ requestId }) => {
    if (ws.ids.has(requestId)) ws.gone.add(requestId)
  })
  cdp.on('Page.frameNavigated', ({ frame }) => {
    if (!frame.parentId) for (const id of ws.ids) ws.gone.add(id)
  })
  cdp.on('Network.webSocketFrameReceived', ({ requestId, response }) => {
    if (!ws.ids.has(requestId)) return
    try {
      const frame = JSON.parse(response.payloadData)
      ws.frames.push({ at: Date.now(), event: frame.event, message: frame.message })
    } catch {
      // Not ours to read.
    }
  })
  return {
    frames: ws.frames,
    liveSocket: () => [...ws.opened].reverse().find((id) => !ws.gone.has(id)) ?? null,
    detach: () => cdp.detach().catch(() => {}),
  }
}

/** Frappe's error body, as `core/exceptions.py` `build_error_body` writes it. */
export function refusalBody(message, title = 'Message') {
  return {
    exception: `frappe.exceptions.ValidationError: ${message}`,
    exc_type: 'ValidationError',
    _server_messages: JSON.stringify([JSON.stringify({ message, title })]),
    message,
    messages: [message],
  }
}

/**
 * Answers `telephony/integrations/` and `telephony/exotel/calls/` inside the browser.
 *
 * - `exotel`: while true, the integrations read answers `integrationsAnswer` (Exotel on, Twilio
 *   off, no default medium, unless a group changes it); while false it goes to the backend as
 *   usual.
 * - `callAnswer(body)`: what the call route answers, `{ status, body }`. The default refuses, so
 *   a group that places no call notices one. The call route never reaches the backend.
 * - `calls`: each request to the call route, with its parsed JSON body.
 */
export async function answerTelephony(page) {
  const fetcher = await page.createCDPSession()
  const state = {
    exotel: false,
    integrationsAnswer: { integrations: { twilio: false, exotel: true }, default_calling_medium: null },
    calls: [],
    callAnswer: () => ({ status: 417, body: refusalBody('Answered in the browser: no call is placed') }),
  }
  const fulfil = (requestId, status, body) =>
    fetcher
      .send('Fetch.fulfillRequest', {
        requestId,
        responseCode: status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(body)).toString('base64'),
      })
      .catch(() => {})
  await fetcher.send('Fetch.enable', {
    patterns: [
      { urlPattern: '*/api/v1/telephony/integrations/*', requestStage: 'Request' },
      { urlPattern: '*/api/v1/telephony/exotel/calls/*', requestStage: 'Request' },
    ],
  })
  fetcher.on('Fetch.requestPaused', ({ requestId, request }) => {
    if (request.url.includes('/telephony/exotel/calls')) {
      let body = null
      try {
        body = JSON.parse(request.postData ?? 'null')
      } catch {
        body = { unreadable: true }
      }
      state.calls.push({ at: Date.now(), method: request.method, body })
      const answer = state.callAnswer(body)
      void fulfil(requestId, answer.status, answer.body)
      return
    }
    if (!state.exotel) {
      fetcher.send('Fetch.continueRequest', { requestId }).catch(() => {})
      return
    }
    void fulfil(requestId, 200, { message: state.integrationsAnswer })
  })
  state.stop = async () => {
    await fetcher.send('Fetch.disable').catch(() => {})
    await fetcher.detach().catch(() => {})
  }
  return state
}

/**
 * The files backend_v2's request log is written to: `CRM_VERIFY_BACKEND_LOG` (comma-separated),
 * else the files the running `manage.py runserver` writes its output to (Linux, `/proc`), else
 * the `--mail-log` files (backend_v2's output). Empty when none is found.
 */
export function backendLogFiles(mailLogs = []) {
  const fromEnv = (process.env.CRM_VERIFY_BACKEND_LOG ?? '').split(',').map((p) => p.trim()).filter(Boolean)
  if (fromEnv.length) return fromEnv.filter((p) => existsSync(p))
  const found = new Set()
  if (existsSync('/proc')) {
    for (const pid of readdirSync('/proc').filter((entry) => /^\d+$/.test(entry))) {
      try {
        const command = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
        if (!command.some((part) => part.endsWith('manage.py')) || !command.includes('runserver')) continue
        if (!command.some((part) => part.endsWith(':8001'))) continue
        for (const fd of ['1', '2']) {
          const target = readlinkSync(`/proc/${pid}/fd/${fd}`)
          if (target.startsWith('/') && existsSync(target) && statSync(target).isFile()) found.add(target)
        }
      } catch {
        // A process that ended, or one that is not ours to read.
      }
    }
  }
  if (found.size) return [...found]
  return mailLogs.filter((p) => existsSync(p))
}

/** Each file's size now, so a later count reads only what was written after. */
export function logOffsets(files) {
  return files.map((file) => ({ file, from: statSync(file).size }))
}

/** How many lines written since `offsets` name `path`. The lines themselves are never printed. */
export function countLogLines(offsets, path) {
  let count = 0
  for (const { file, from } of offsets) {
    const text = readFileSync(file).subarray(from).toString('utf8')
    count += text.split('\n').filter((line) => line.includes(path)).length
  }
  return count
}
