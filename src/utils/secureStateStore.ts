import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import type { StateStore } from 'oidc-client-ts'

// oidc-client-ts storage on top of the Keystore/Keychain, for native builds only: it holds the
// refresh token.
const PREFIX = 'oidc.'

export const secureStateStore: StateStore = {
  async set(key, value) {
    await SecureStorage.setItem(PREFIX + key, value)
  },

  async get(key) {
    try {
      return await SecureStorage.getItem(PREFIX + key)
    } catch {
      // Unreadable (e.g. the Keystore key is gone): drop it, so the next login starts clean.
      await SecureStorage.removeItem(PREFIX + key).catch(() => {})
      return null
    }
  },

  async remove(key) {
    const value = await this.get(key)
    await SecureStorage.removeItem(PREFIX + key)
    return value
  },

  async getAllKeys() {
    const keys = await SecureStorage.keys()
    return keys.filter((key) => key.startsWith(PREFIX)).map((key) => key.slice(PREFIX.length))
  },
}
