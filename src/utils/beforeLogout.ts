// What has to be done with the login before it is gone. Separate from useKeycloak.ts, which the code that does it needs itself.
const tasks = new Set<() => Promise<void>>()

export function beforeLogout(task: () => Promise<void>): void {
  tasks.add(task)
}

// Never throws: nothing may keep the user from signing out. The tasks limit their time themselves.
export async function runBeforeLogout(): Promise<void> {
  await Promise.allSettled([...tasks].map((task) => task()))
}
