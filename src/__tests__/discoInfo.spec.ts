import { describe, it, expect } from 'vitest'
import { $iq } from 'strophe.js'
import { discoInfoReply, NS_DISCO_INFO } from '../utils/discoInfo'

function request(query: Record<string, string> = {}): Element {
  return $iq({ type: 'get', from: 'camera@site.example/pyobs', id: 'abc' })
    .c('query', { xmlns: NS_DISCO_INFO, ...query })
    .tree()
}

describe('discoInfoReply', () => {
  it('answers the sender with the same id', () => {
    const reply = discoInfoReply(request())
    expect(reply.getAttribute('type')).toBe('result')
    expect(reply.getAttribute('to')).toBe('camera@site.example/pyobs')
    expect(reply.getAttribute('id')).toBe('abc')
  })

  it('says it is a client without pyobs interfaces', () => {
    const reply = discoInfoReply(request())
    expect(reply.getElementsByTagName('identity')[0]!.getAttribute('category')).toBe('client')
    const features = Array.from(reply.getElementsByTagName('feature'), (f) => f.getAttribute('var'))
    expect(features).toEqual([NS_DISCO_INFO])
  })

  it('repeats a requested node', () => {
    const reply = discoInfoReply(request({ node: 'some#node' }))
    expect(reply.getElementsByTagName('query')[0]!.getAttribute('node')).toBe('some#node')
  })
})
