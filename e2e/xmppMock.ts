import { randomUUID } from 'node:crypto'
import type { Page, WebSocketRoute } from '@playwright/test'

// A WebSocket that plays the part of an XMPP server: login, resource binding, modules that are online,
// and their log events.

export type XmppMock = {
  log: (module: string, data: { time: string; level: string; filename?: string; line?: number; message: string }, uuid?: string) => void
  // The connection is lost.
  drop: () => void
  // Connections opened so far, and those open now.
  opened: () => number
  open: () => number
  // No new connection from now on.
  refuse: () => void
  // The server takes connections, but never says anything.
  hang: () => void
  // Back to normal.
  accept: () => void
  // A module goes offline.
  leave: (module: string) => void
  // It comes (back) online.
  enter: (module: string) => void
  // What a module answers to a method call: the XML of the value, '' for nothing. Nobody answers without it.
  rpc?: (user: string, method: string, params: string) => string
  // What the modules publish: the fields of a state as XML, by `<module>:<interface>`. Change one with `publish`.
  states: Record<string, string>
  publish: (name: string, state: string) => void
}

// Which accounts are connected right now.
export const online = new Set<string>()

// `modules`: the interfaces of each, by name, or as XML if the commands matter.
export async function mockXmpp(page: Page, domain: string, modules: Record<string, string[]> = {}): Promise<XmppMock> {
  let refusing = false
  let hanging = false
  let socket: WebSocketRoute | undefined
  let opened = 0
  const open = new Set<WebSocketRoute>()
  const mock = { states: {} } as XmppMock
  const stateItems = (name: string) => `<items node="pyobs:state:${name}:1"><item id="current"><state xmlns="pyobs:state">${mock.states[name]}</state></item></items>`
  await page.routeWebSocket(`wss://${domain}/ws`, (ws) => {
    socket = ws
    opened++
    open.add(ws)
    let user = ''
    ws.onMessage((raw) => {
      const text = String(raw)
      if (hanging) return
      if (refusing) return ws.send('<close xmlns="urn:ietf:params:xml:ns:xmpp-framing"/>')
      if (text.startsWith('<open')) {
        ws.send(`<open xmlns="urn:ietf:params:xml:ns:xmpp-framing" from="${domain}" id="s" version="1.0"/>`)
        const features = user
          ? '<bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"/>'
          : '<mechanisms xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><mechanism>PLAIN</mechanism></mechanisms>'
        ws.send(`<stream:features xmlns:stream="http://etherx.jabber.org/streams" xmlns="jabber:client">${features}</stream:features>`)
      } else if (text.startsWith('<auth')) {
        const [, name, password] = Buffer.from(/>([^<]*)</.exec(text)![1]!, 'base64').toString().split('\0')
        if (password !== 'right') {
          ws.send('<failure xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><not-authorized/></failure>')
          return
        }
        user = `${name}@${domain}`
        ws.send('<success xmlns="urn:ietf:params:xml:ns:xmpp-sasl"/>')
      } else if (text.includes('xmpp-bind')) {
        const id = /id=['"]([^'"]*)/.exec(text)![1]
        online.add(user)
        ws.send(`<iq xmlns="jabber:client" type="result" id="${id}"><bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"><jid>${user}/web</jid></bind></iq>`)
      } else if (/^<presence(?![^>]* to=)/.test(text)) {
        for (const name of Object.keys(modules)) ws.send(`<presence xmlns="jabber:client" from="${name}@${domain}/pyobs"/>`)
      } else if (text.includes('disco#info') && text.includes('/pyobs')) {
        const id = /id=['"]([^'"]*)/.exec(text)![1]
        const name = /to=['"]([^@'"]*)@/.exec(text)![1]!
        const interfaces = modules[name]!.map((i) => i.startsWith('<') ? i : `<interface xmlns="urn:pyobs:interface:${i}:1"/>`).join('')
        ws.send(
          `<iq xmlns="jabber:client" type="result" id="${id}" from="${name}@${domain}/pyobs"><query xmlns="http://jabber.org/protocol/disco#info">` +
            `<identity category="client" type="pyobs" name="${name}"/>${interfaces}</query></iq>`,
        )
      } else if (/node=['"]pyobs:state:/.test(text)) {
        const id = /id=['"]([^'"]*)/.exec(text)![1]
        const name = /pyobs:state:([^'"]*):\d+['"]/.exec(text)![1]!
        // Without a state the module has no such node, as before.
        if (mock.states[name] === undefined) return
        const answer = text.includes('<items') ? `<pubsub xmlns="http://jabber.org/protocol/pubsub">${stateItems(name)}</pubsub>` : ''
        ws.send(`<iq xmlns="jabber:client" type="result" id="${id}" from="pubsub.${domain}">${answer}</iq>`)
      } else if (text.includes('jabber:iq:rpc') && mock.rpc) {
        const id = /id=['"]([^'"]*)/.exec(text)![1]
        const to = /to=['"]([^'"]*)/.exec(text)![1]
        const value = mock.rpc(user, /<methodName>([^<]*)/.exec(text)![1]!, text)
        const param = value && `<param><value><value xmlns="urn:pyobs:rpc:1">${value}</value></value></param>`
        ws.send(`<iq xmlns="jabber:client" type="result" id="${id}" from="${to}"><query xmlns="jabber:iq:rpc"><methodResponse><params>${param}</params></methodResponse></query></iq>`)
      } else if (text.startsWith('<close')) {
        online.delete(user)
        ws.send('<close xmlns="urn:ietf:params:xml:ns:xmpp-framing"/>')
        open.delete(ws)
        ws.close()
      }
    })
    ws.onClose(() => {
      open.delete(ws)
      online.delete(user)
    })
  })
  const { states } = mock
  return Object.assign(mock, {
    states,
    log: (module, data, uuid = randomUUID()) =>
      socket!.send(
        `<message xmlns="jabber:client" type="headline" from="pubsub.${domain}"><event xmlns="http://jabber.org/protocol/pubsub#event">` +
          `<items node="pyobs:event:${module}:LogEvent:1"><item id="current"><event xmlns="pyobs:event">` +
          JSON.stringify({ type: 'LogEvent', timestamp: 0, uuid, data }) +
          '</event></item></items></event></message>',
      ),
    publish: (name, state) => {
      mock.states[name] = state
      socket!.send(`<message xmlns="jabber:client" type="headline" from="pubsub.${domain}"><event xmlns="http://jabber.org/protocol/pubsub#event">${stateItems(name)}</event></message>`)
    },
    drop: () => socket!.close(),
    opened: () => opened,
    open: () => open.size,
    refuse: () => void (refusing = true),
    hang: () => void (hanging = true),
    accept: () => void (refusing = hanging = false),
    leave: (module) => socket!.send(`<presence xmlns="jabber:client" type="unavailable" from="${module}@${domain}/pyobs"/>`),
    enter: (module) => socket!.send(`<presence xmlns="jabber:client" from="${module}@${domain}/pyobs"/>`),
  } satisfies XmppMock)
}
