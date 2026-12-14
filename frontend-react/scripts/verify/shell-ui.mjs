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

/** Open the user menu and return its rows' labels, in order. */
export async function openUserMenu(page) {
  await page.waitForSelector(USER_MENU, { timeout: 10000 })
  await page.click(USER_MENU)
  await page.waitForSelector('[role="menu"]', { timeout: 5000 })
  return page.$$eval('[role="menu"] [role="menuitem"]', (items) =>
    items.map((item) => item.innerText.trim()),
  )
}

/** Close the user menu without choosing anything. */
export async function closeUserMenu(page) {
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 5000 })
}

/** Sign out the way a user does: the user menu's Log out row. */
export async function signOutThroughMenu(page) {
  await openUserMenu(page)
  const items = await page.$$('[role="menu"] [role="menuitem"]')
  for (const item of items) {
    if ((await item.evaluate((el) => el.innerText.trim())) === 'Log out') {
      await item.click()
      return
    }
  }
  throw new Error('the user menu has no Log out row')
}
