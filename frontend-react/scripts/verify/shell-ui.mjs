/**
 * The shell's controls as the browser script drives them: the user menu, signing out from
 * it, and the name it shows. Shared by the `auth`, `shell` and `sign-out` groups.
 */

const USER_MENU = 'button[aria-label="User menu"]'

/** The full name the user menu shows (`UserDropdown.vue` shows `user.full_name`). */
export async function shownFullName(page) {
  return page.$eval('[data-testid="user-full-name"]', (el) => el.innerText.trim()).catch(() => '')
}

/**
 * The signed-in user's row in the users directory, read with the page's own token: the
 * name the shell should show and the role it decides by.
 */
export async function directoryUser(page) {
  return page.evaluate(async () => {
    const token = localStorage.getItem('crm:access_token')
    const response = await fetch('/api/v1/users/directory/', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const [allUsers] = (await response.json()).message
    return allUsers.find((user) => user.session_user) ?? null
  })
}

/** Wait until the user menu shows the signed-in user's full name. */
export async function waitForShellUser(page, fullName, timeout = 15000) {
  await page.waitForFunction(
    (name) => {
      const el = document.querySelector('[data-testid="user-full-name"]')
      return location.pathname !== '/login' && el && el.innerText.trim() === name
    },
    { timeout },
    fullName,
  )
}

const menuRows = (page) =>
  page.$$eval('[role="menu"] [role="menuitem"]', (items) => items.map((item) => item.innerText.trim()))

/**
 * Open the user menu and return its rows' labels, in order.
 *
 * The rows are `FCRM Settings.dropdown_items`, so a menu opened before the settings arrive is
 * open and empty, and fills in when they do (Vue's `UserDropdown.vue` does the same). Reading
 * it as soon as it opened read no rows most times right after a page load; this waits for them.
 */
export async function openUserMenu(page) {
  await page.waitForSelector(USER_MENU, { timeout: 10000 })
  await page.click(USER_MENU)
  await page.waitForSelector('[role="menu"]', { timeout: 5000 })
  await page.waitForFunction(
    () => document.querySelectorAll('[role="menu"] [role="menuitem"]').length > 0,
    { timeout: 15000 },
  )
  return menuRows(page)
}

/** Close the user menu without choosing anything. */
export async function closeUserMenu(page) {
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 5000 })
}

/** Sign out the way a user does: the user menu's Log out row, once the menu shows it. */
export async function signOutThroughMenu(page) {
  await openUserMenu(page)
  const row = await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(
          (item) => item.innerText.trim() === 'Log out',
        ),
      { timeout: 15000 },
    )
    .catch(async () => {
      throw new Error(`the user menu has no Log out row (rows: ${JSON.stringify(await menuRows(page))})`)
    })
  await row.asElement().click()
}

/**
 * Where the page is, for a step that asserts it: `?settings=<screen>` while Settings is open over
 * a screen, else the path. An old `/settings/...` address that did not redirect reads as its path.
 */
export const addressOf = (page) =>
  page.evaluate(() => {
    const screen = new URLSearchParams(location.search).get('settings')
    return screen === null ? location.pathname : `?settings=${screen}`
  })

/** `/settings/users` as the address it redirects to, for `addressOf`; any other path as it is. */
export const settledAddress = (to) => (to.startsWith('/settings/') ? `?settings=${to.slice('/settings/'.length)}` : to)

/**
 * Wait until the page is at `to`. An old `/settings/<screen>` address means where it leads:
 * the `settings` parameter on another screen.
 */
export async function waitForAddress(page, to, timeout = 15000) {
  await page
    .waitForFunction(
      (want) => {
        const screen = new URLSearchParams(location.search).get('settings')
        return !location.pathname.startsWith('/settings') && (screen === null ? location.pathname : `?settings=${screen}`) === want
      },
      { timeout },
      settledAddress(to),
    )
    .catch(async () => {
      throw new Error(`the address is ${await page.evaluate(() => location.pathname + location.search)}, not ${settledAddress(to)}`)
    })
}
