import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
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
    // Assigning undefined would store the text "undefined"; CI has no TMPDIR.
    if (saved === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = saved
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

  it('removes a lists-bulk downloads folder with what is in it', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cleanup-test-'))
    process.env.TMPDIR = dir
    mkdirSync(path.join(dir, 'verify-downloads-ab12'))
    writeFileSync(path.join(dir, 'verify-downloads-ab12', 'CRM Lead.csv'), '')
    mkdirSync(path.join(dir, 'other'))
    expect(removeMailLogs()).toEqual(['verify-downloads-ab12'])
    expect(readdirSync(dir)).toEqual(['other'])
  })
})
