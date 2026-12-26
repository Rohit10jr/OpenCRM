import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { addCleanup, pendingCleanups, removeMailLogs, runCleanups } from './cleanup.mjs'

describe('the clean-up registry', () => {
  it('runs what is registered, newest first, each once, and reports failures', async () => {
    const order = []
    addCleanup('first', async () => order.push('first'))
    addCleanup('second', async () => {
      order.push('second')
      throw new Error('refused')
    })
    const forget = addCleanup('forgotten', async () => order.push('forgotten'))
    forget()

    expect(pendingCleanups()).toEqual(['first', 'second'])
    const failures = await runCleanups(() => {})
    expect(order).toEqual(['second', 'first'])
    expect(failures).toEqual(['second: refused'])
    expect(pendingCleanups()).toEqual([])
    expect(await runCleanups(() => {})).toEqual([])
  })
})

describe('removeMailLogs', () => {
  const saved = process.env.TMPDIR
  afterEach(() => {
    process.env.TMPDIR = saved
  })

  it('removes the catcher’s logs from the temp directory and nothing else', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cleanup-test-'))
    process.env.TMPDIR = dir
    for (const name of ['verify-mail-ab12.log', 'verify-mail-cd34.log', 'other.log', 'verify-mail-x.txt']) {
      writeFileSync(path.join(dir, name), '')
    }
    expect(removeMailLogs().sort()).toEqual(['verify-mail-ab12.log', 'verify-mail-cd34.log'])
    expect(readdirSync(dir).sort()).toEqual(['other.log', 'verify-mail-x.txt'])
  })
})
