import { describe, it, expect, beforeEach, vi } from 'vitest'

const removePassword = vi.fn(async () => {})
const removeVfsToken = vi.fn(async () => {})

vi.mock('@/composables/useXmpp', async () => {
  const { ref } = await import('vue')
  const jid = ref('')
  const modules = ref([])
  return { useXmpp: () => ({ jid, modules, executeMethod: vi.fn() }) }
})
vi.mock('@/composables/useCredentialStore', () => ({
  useCredentialStore: () => ({ removePassword, removeVfsToken }),
}))

beforeEach(() => {
  localStorage.clear()
  removePassword.mockClear()
  removeVfsToken.mockClear()
  vi.resetModules()
})

describe('forgetLoginData', () => {
  it('removes the password, VFS endpoints and tokens, and the cached push selection of one login', async () => {
    localStorage.setItem(
      'pyobs_vfs_config',
      JSON.stringify({
        'tim@a.example': [{ root: 'cache', baseUrl: 'https://a/cache' }, { root: 'raw', baseUrl: 'https://a/raw' }],
        'op@a.example': [{ root: 'cache', baseUrl: 'https://a/cache' }],
      }),
    )
    localStorage.setItem('pyobs_push_preferences', JSON.stringify({ 'tim@a.example': ['crash'], 'op@a.example': ['crash'] }))
    const { forgetLoginData } = await import('../composables/useLoginCleanup')

    await forgetLoginData('tim@a.example/pyobs')

    expect(removePassword).toHaveBeenCalledWith('tim@a.example')
    expect(removeVfsToken.mock.calls).toEqual([
      ['tim@a.example', 'cache'],
      ['tim@a.example', 'raw'],
    ])
    expect(Object.keys(JSON.parse(localStorage.getItem('pyobs_vfs_config')!))).toEqual(['op@a.example'])
    expect(Object.keys(JSON.parse(localStorage.getItem('pyobs_push_preferences')!))).toEqual(['op@a.example'])
  })

  it('leaves another login of the same site alone', async () => {
    localStorage.setItem('pyobs_vfs_config', JSON.stringify({ 'op@a.example': [{ root: 'cache', baseUrl: 'https://a/cache' }] }))
    const { forgetLoginData } = await import('../composables/useLoginCleanup')
    await forgetLoginData('tim@a.example')
    expect(removeVfsToken).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem('pyobs_vfs_config')!)).toHaveProperty(['op@a.example'])
  })
})
