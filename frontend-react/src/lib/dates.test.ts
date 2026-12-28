import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  commitDate,
  commitDateTime,
  commitRange,
  commitTime,
  datePattern,
  dayForKey,
  dateSettings,
  formatDate,
  formatField,
  formatRangeText,
  instantOf,
  monthDays,
  parseDate,
  parseDateTime,
  parseRange,
  parseTime,
  pickDay,
  pickTime,
  prettyDate,
  readInstant,
  storedDay,
  timeOptionAt,
  TIME_OPTIONS,
  today,
  wallOf,
  type DateSettings,
} from './dates'

/** The browser's zone is given as one that is nobody else's, so a result that used it would show. */
const BROWSER = 'Pacific/Auckland'
const settings = (over: { date?: string; time?: string; user?: string; system?: string } = {}): DateSettings =>
  dateSettings(
    {
      sysdefaults: { date_format: over.date ?? 'dd/mm/yyyy', time_format: over.time ?? 'HH:mm' },
      timezone: { system: over.system ?? 'UTC', user: over.user ?? 'Asia/Kolkata' },
    },
    BROWSER,
  )
const iso = (instant: number) => new Date(instant).toISOString()

describe('dateSettings', () => {
  it("shows the user's zone, else the system's, else the browser's", () => {
    expect(settings().zone).toBe('Asia/Kolkata')
    expect(settings({ user: '', system: 'Europe/Berlin' }).zone).toBe('Europe/Berlin')
    expect(settings({ user: 'Not/AZone', system: 'Europe/Berlin' }).zone).toBe('Europe/Berlin')
    expect(dateSettings(undefined, BROWSER)).toEqual({
      dateFormat: 'YYYY-MM-DD',
      timeFormat: 'HH:mm:ss',
      zone: BROWSER,
      systemZone: 'UTC',
    })
  })
})

describe('the formats Defaults offers', () => {
  const stored = '2026-12-05T10:07:09.123456Z'
  it.each([
    ['yyyy-mm-dd', '2026-12-05'],
    ['dd-mm-yyyy', '05-12-2026'],
    ['dd/mm/yyyy', '05/12/2026'],
    ['dd.mm.yyyy', '05.12.2026'],
    ['mm/dd/yyyy', '12/05/2026'],
    ['mm-dd-yyyy', '12-05-2026'],
  ])('%s', (format, shown) => {
    const s = settings({ date: format })
    expect(formatField('Date', '2026-12-05', s)).toBe(shown)
    expect(formatField('Datetime', stored, s)).toBe(`${shown} 15:37`)
    expect(parseDate(shown, s)).toBe('2026-12-05')
    expect(commitDateTime(`${shown} 15:38`, stored, s)).toBe('2026-12-05T10:08:00.000Z')
  })

  it('the two Time Formats', () => {
    expect(formatField('Datetime', stored, settings({ time: 'HH:mm:ss' }))).toBe('05/12/2026 15:37:09')
    expect(formatField('Time', '09:05:30', settings({ time: 'HH:mm:ss' }))).toBe('09:05:30')
    expect(formatField('Time', '09:05:30', settings({ time: 'HH:mm' }))).toBe('09:05')
  })

  it('falls back to the ISO date', () => {
    expect(datePattern('')).toBe('YYYY-MM-DD')
    expect(datePattern(undefined)).toBe('YYYY-MM-DD')
  })
})

describe('showing', () => {
  it("a Datetime in the user's zone, not the browser's", () => {
    expect(formatDate('2026-12-14T20:00:00Z', settings())).toBe('Tue, Dec 15, 2026 1:30 am')
    expect(formatDate('2026-12-14T20:00:00Z', settings({ user: 'America/New_York' }))).toBe('Mon, Dec 14, 2026 3:00 pm')
  })

  it('a Date as it is, in any zone', () => {
    for (const user of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
      expect(formatField('Date', '2026-12-31', settings({ user }))).toBe('31/12/2026')
    }
  })

  it("Vue's own formats", () => {
    const s = settings({ user: 'UTC' })
    expect(formatDate('2026-12-14T15:05:00Z', s, 'D MMM, hh:mm a')).toBe('14 Dec, 03:05 pm')
    expect(formatDate('2026-12-14T00:05:00Z', s, 'ddd, MMM D, YYYY | hh:mm a')).toBe('Mon, Dec 14, 2026 | 12:05 am')
    expect(formatDate('2026-12-14T15:05:00Z', s, 'MMM D, dddd')).toBe('Dec 14, Monday')
    expect(formatDate('2026-05-04T15:05:09Z', s, 'YYYY_MM_DD_HH_mm_ss')).toBe('2026_05_04_15_05_09')
  })

  it('nothing for no value, and text that is not a date as it is', () => {
    expect(formatDate(null, settings())).toBe('')
    expect(formatDate('soon', settings())).toBe('soon')
    expect(formatField('Date', '', settings())).toBe('')
  })
})

describe('text that is no date', () => {
  const s = settings({ user: 'UTC' })

  it.each(['2026-13-05', '2026-00-10', '2026-02-30', '2026-13-05 10:00:00', '2026-01-05 25:00:00', '2026-13-05T10:00:00Z', 'Deal 12', '5'])(
    '%j is shown as it is, and is no instant and no day',
    (text) => {
      expect(readInstant(text, s)).toBeNull()
      expect(formatField('Date', text, s)).toBe(text)
      expect(formatField('Datetime', text, s)).toBe(text)
      if (!text.includes('25:00')) expect(storedDay(text)).toBe('')
    },
  )

  it('a stored day is its first ten characters', () => {
    expect(storedDay('2026-12-14')).toBe('2026-12-14')
    expect(storedDay(null)).toBe('')
  })
})

describe('instants and wall clocks', () => {
  it('reads a datetime without a zone in the system zone', () => {
    const s = settings({ system: 'Asia/Kolkata' })
    expect(iso(readInstant('2026-12-14 05:30:00', s) as number)).toBe('2026-12-14T00:00:00.000Z')
    expect(iso(readInstant('2026-12-14T05:30', s) as number)).toBe('2026-12-14T00:00:00.000Z')
    expect(iso(readInstant('2026-12-14T05:30:00Z', s) as number)).toBe('2026-12-14T05:30:00.000Z')
    expect(iso(readInstant('2026-12-14 05:30:00+05:30', s) as number)).toBe('2026-12-14T00:00:00.000Z')
    expect(readInstant('nothing', s)).toBeNull()
  })

  it('goes both ways, hour by hour, over both clock changes of a year', () => {
    for (const zone of ['America/New_York', 'Europe/Berlin', 'Australia/Lord_Howe', 'Asia/Kolkata', 'Pacific/Apia']) {
      for (const start of ['2026-03-07', '2026-03-28', '2026-04-04', '2026-10-03', '2026-10-24', '2026-10-31']) {
        for (let hour = 0; hour < 48; hour += 1) {
          const instant = Date.parse(`${start}T00:00:00Z`) + hour * 3_600_000
          const wall = wallOf(instant, zone)
          expect(wallOf(instantOf(wall, zone), zone)).toEqual(wall)
        }
      }
    }
  })

  it('takes the first of an hour that happens twice, and moves past one that does not', () => {
    const at = (day: number, month: number, hour: number, minute: number) =>
      iso(instantOf({ year: 2026, month, day, hour, minute, second: 0 }, 'America/New_York'))
    expect(at(1, 11, 1, 30)).toBe('2026-11-01T05:30:00.000Z')
    expect(at(8, 3, 2, 30)).toBe('2026-03-08T07:30:00.000Z')
    expect(at(8, 3, 1, 59)).toBe('2026-03-08T06:59:00.000Z')
    expect(at(8, 3, 3, 0)).toBe('2026-03-08T07:00:00.000Z')
  })
})

describe('what is typed', () => {
  const s = settings()

  it('a date in the system format, unpadded or with another separator, as ISO, or by name', () => {
    expect(parseDate('5/12/2026', s)).toBe('2026-12-05')
    expect(parseDate(' 05.12.2026 ', s)).toBe('2026-12-05')
    expect(parseDate('5/12/2026', settings({ date: 'mm/dd/yyyy' }))).toBe('2026-05-12')
    expect(parseDate('2026-12-05', s)).toBe('2026-12-05')
    expect(parseDate('5 Dec 2026', s)).toBe('2026-12-05')
    expect(parseDate('December 5, 2026', s)).toBe('2026-12-05')
  })

  it.each(['31/02/2026', '13/13/2026', 'tomorrow', '5/12', '5/12/26', '05/12/2026 10:00', '2026-12-055'])('not %s', (text) => {
    expect(parseDate(text, s)).toBeNull()
  })

  it('no guess at the month when the format does not say', () => {
    expect(parseDate('05/12/2026', settings({ date: 'yyyy-mm-dd' }))).toBeNull()
  })

  it.each([
    ['15:00', 15, 0, 0],
    ['1500', 15, 0, 0],
    ['930', 9, 30, 0],
    ['9:30:15', 9, 30, 15],
    ['3pm', 15, 0, 0],
    ['3.30 PM', 15, 30, 0],
    ['12 am', 0, 0, 0],
    ['12:15 pm', 12, 15, 0],
    ['7', 7, 0, 0],
  ])('the time %s', (text, hour, minute, second) => {
    expect(parseTime(text)).toEqual({ hour, minute, second })
  })

  it.each(['25:00', '10:60', '13 pm', '0 am', 'noon', '', '10.5', '12345'])('not the time %j', (text) => {
    expect(parseTime(text)).toBeNull()
  })

  it('a date and time, or a date alone at midnight', () => {
    expect(parseDateTime('05/12/2026 3:30 pm', s)).toEqual({ year: 2026, month: 12, day: 5, hour: 15, minute: 30, second: 0 })
    expect(parseDateTime('2026-12-05T15:30', s)).toMatchObject({ day: 5, hour: 15 })
    expect(parseDateTime('05/12/2026', s)).toMatchObject({ hour: 0, minute: 0 })
    expect(parseDateTime('05/12/2026 later', s)).toBeNull()
  })

  it('a range, put in order', () => {
    expect(parseRange('01/12/2026 to 05/12/2026', s)).toEqual(['2026-12-01', '2026-12-05'])
    expect(parseRange('05/12/2026 - 01/12/2026', s)).toEqual(['2026-12-01', '2026-12-05'])
    expect(parseRange('01-12-2026,05-12-2026', s)).toEqual(['2026-12-01', '2026-12-05'])
    expect(parseRange('01/12/2026', s)).toBeNull()
  })
})

describe('what a control commits', () => {
  const s = settings({ user: 'America/New_York' })
  const value = '2026-12-14T20:15:42.123456Z'

  it('a Datetime box holding a day alone says what its calendar and its time say', () => {
    const day = '2026-12-14'
    const wall = wallOf(readInstant(day, s) as number, s.zone)
    expect(wall).toMatchObject({ day: 13, hour: 19 })
    expect(formatField('Datetime', day, s)).toBe('13/12/2026 19:00')
    expect(formatField('Date', day, s)).toBe('14/12/2026')
  })

  it('nothing while the text is still the value, whatever the format hides', () => {
    expect(formatField('Datetime', value, s)).toBe('14/12/2026 15:15')
    expect(commitDateTime('14/12/2026 15:15', value, s)).toBeUndefined()
    expect(commitDate('14/12/2026', '2026-12-14', s)).toBeUndefined()
    expect(commitTime('09:05', '09:05:30', s)).toBeUndefined()
  })

  it('nothing for either pass of an hour that happens twice', () => {
    for (const stored of ['2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z']) {
      expect(formatField('Datetime', stored, s)).toBe('01/11/2026 01:30')
      expect(commitDateTime('01/11/2026 01:30', stored, s)).toBeUndefined()
    }
  })

  it('null when cleared, nothing for text that cannot be read', () => {
    expect(commitDateTime('', value, s)).toBeNull()
    expect(commitDateTime('', null, s)).toBeUndefined()
    expect(commitDateTime('whenever', value, s)).toBeUndefined()
    expect(commitDate('', '2026-12-14', s)).toBeNull()
    expect(commitDate('32/12/2026', '2026-12-14', s)).toBeUndefined()
    expect(commitTime('', '09:00:00', s)).toBeNull()
    expect(commitTime('3pm', null, s)).toBe('15:00:00')
  })

  it('a range once both ends are read', () => {
    const range = ['2026-12-01', '2026-12-05'] as const
    expect(formatRangeText(range, s)).toBe('01/12/2026 to 05/12/2026')
    expect(formatRangeText(['2026-12-01', ''], s)).toBe('')
    expect(commitRange('01/12/2026 to 05/12/2026', range, s)).toBeUndefined()
    expect(commitRange('01/12/2026 to 06/12/2026', range, s)).toEqual(['2026-12-01', '2026-12-06'])
    expect(commitRange('01/12/2026 to', range, s)).toBeUndefined()
    expect(commitRange('', range, s)).toBeNull()
    expect(commitRange('', ['', ''], s)).toBeUndefined()
  })

  it("the instant of the typed wall clock in the user's zone, summer and winter", () => {
    expect(commitDateTime('14/12/2026 09:00', value, s)).toBe('2026-12-14T14:00:00.000Z')
    expect(commitDateTime('14/07/2026 09:00', value, s)).toBe('2026-07-14T13:00:00.000Z')
  })

  it("a filter's datetime in the server's zone", () => {
    const berlin = settings({ user: 'America/New_York', system: 'Europe/Berlin' })
    expect(commitDateTime('14/12/2026 09:00', '', berlin, 'system')).toBe('2026-12-14 15:00:00')
    expect(formatField('Datetime', '2026-12-14 15:00:00', berlin)).toBe('14/12/2026 09:00')
  })

  it('a day picked keeps the time of day, over a clock change too', () => {
    expect(pickDay('2026-07-01', value, s)).toBe('2026-07-01T19:15:42.000Z')
    expect(pickDay('2026-12-14', value, s)).toBeUndefined()
    expect(pickDay('2026-12-20', null, s)).toBe('2026-12-20T05:00:00.000Z')
  })

  it('a time picked keeps the day', () => {
    expect(pickTime({ hour: 23, minute: 45, second: 0 }, value, s)).toBe('2026-12-15T04:45:00.000Z')
    expect(pickTime({ hour: 9, minute: 0, second: 0 }, null, s)).toBeUndefined()
  })
})

describe('the calendar', () => {
  it('six weeks from the Sunday on or before the first', () => {
    const days = monthDays('2026-12-17')
    expect(days).toHaveLength(42)
    expect([days[0], days[2], days[41]]).toEqual(['2026-11-29', '2026-12-01', '2027-01-09'])
    expect(monthDays('2026-11-05')[0]).toBe('2026-11-01')
  })

  it('moves by days and months, stopping at a short month’s end', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15')
    expect(addMonths('2026-12-31', 12)).toBe('2027-12-31')
  })

  it('moves by the keys frappe-ui moves by', () => {
    const from = '2026-12-16' // a Wednesday
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((key) => dayForKey(from, key, false))).toEqual([
      '2026-12-15', '2026-12-17', '2026-12-09', '2026-12-23',
    ])
    expect(['Home', 'End'].map((key) => dayForKey(from, key, false))).toEqual(['2026-12-13', '2026-12-19'])
    expect(['PageUp', 'PageDown'].map((key) => dayForKey(from, key, false))).toEqual(['2026-11-16', '2027-01-16'])
    expect(['PageUp', 'PageDown'].map((key) => dayForKey(from, key, true))).toEqual(['2025-12-16', '2027-12-16'])
    expect(dayForKey(from, 'a', false)).toBeNull()
  })

  it('opens the time list at the quarter hour at or before the time', () => {
    expect(TIME_OPTIONS[timeOptionAt({ hour: 15, minute: 37, second: 0 })]).toBe('15:30')
    expect(TIME_OPTIONS[timeOptionAt({ hour: 0, minute: 0, second: 0 })]).toBe('00:00')
    expect(TIME_OPTIONS).toHaveLength(96)
  })

  it("today is the user's", () => {
    const now = Date.parse('2026-12-14T20:00:00Z')
    expect(today(settings(), now)).toBe('2026-12-15')
    expect(today(settings({ user: 'America/New_York' }), now)).toBe('2026-12-14')
  })
})

describe('prettyDate (Vue utils, long form)', () => {
  const now = new Date('2026-12-14T12:00:00Z')
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString()

  it('words a time ahead as Vue does', () => {
    expect(prettyDate(at(30), now)).toBe('just now')
    expect(prettyDate(at(90), now)).toBe('in 1 minute')
    expect(prettyDate(at(45 * 60), now)).toBe('in 45 minutes')
    expect(prettyDate(at(90 * 60), now)).toBe('in 1 hour')
    expect(prettyDate(at(5 * 3600 + 59), now)).toBe('in 5 hours')
    expect(prettyDate(at(30 * 3600), now)).toBe('tomorrow')
    expect(prettyDate(at(3 * 86400), now)).toBe('in 3 days')
    expect(prettyDate(at(15 * 86400), now)).toBe('in 2 weeks')
  })

  it('words a time past as Vue does', () => {
    expect(prettyDate(at(-30), now)).toBe('just now')
    expect(prettyDate(at(-100), now)).toBe('1 minute ago')
    expect(prettyDate(at(-600), now)).toBe('10 minutes ago')
    expect(prettyDate(at(-3 * 3600), now)).toBe('3 hours ago')
    expect(prettyDate(at(-30 * 3600), now)).toBe('yesterday')
    expect(prettyDate(at(-10 * 86400), now)).toBe('1 week ago')
  })
})
