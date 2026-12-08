import { $iq } from 'strophe.js'

// XEP-0030: every XMPP entity has to answer disco#info. pyobs modules ask every peer that comes
// online which interfaces it has, and a query without an answer stays open until we are gone. This
// client has none, so the answer is just "a client".
export const NS_DISCO_INFO = 'http://jabber.org/protocol/disco#info'

export function discoInfoReply(request: Element): Element {
  const from = request.getAttribute('from')
  const id = request.getAttribute('id')
  const node = request.getElementsByTagName('query')[0]?.getAttribute('node')

  return $iq({ type: 'result', ...(from ? { to: from } : {}), ...(id ? { id } : {}) })
    .c('query', { xmlns: NS_DISCO_INFO, ...(node ? { node } : {}) })
    .c('identity', { category: 'client', type: 'web', name: 'pyobs web client' })
    .up()
    .c('feature', { var: NS_DISCO_INFO })
    .tree()
}
