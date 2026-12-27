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
}

// Which accounts are connected right now.
export const online = new Set<string>()

export async function mockXmpp(page: Page, domain: string, modules: Record<string, string[]> = {}): Promise<XmppMock> {
  let refusing = false
  let hanging = false
  let socket: WebSocketRoute | undefined
  let opened = 0
  const open = new Set<WebSocketRoute>()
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
        const interfaces = modules[name]!.map((i) => `<interface xmlns="urn:pyobs:interface:${i}:1"/>`).join('')
        ws.send(
          `<iq xmlns="jabber:client" type="result" id="${id}" from="${name}@${domain}/pyobs"><query xmlns="http://jabber.org/protocol/disco#info">` +
            `<identity category="client" type="pyobs" name="${name}"/>${interfaces}</query></iq>`,
        )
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
  return {
    log: (module, data, uuid = randomUUID()) =>
      socket!.send(
        `<message xmlns="jabber:client" type="headline" from="pubsub.${domain}"><event xmlns="http://jabber.org/protocol/pubsub#event">` +
          `<items node="pyobs:event:${module}:LogEvent:1"><item id="current"><event xmlns="pyobs:event">` +
          JSON.stringify({ type: 'LogEvent', timestamp: 0, uuid, data }) +
          '</event></item></items></event></message>',
      ),
    drop: () => socket!.close(),
    opened: () => opened,
    open: () => open.size,
    refuse: () => void (refusing = true),
    hang: () => void (hanging = true),
    accept: () => void (refusing = hanging = false),
    leave: (module) => socket!.send(`<presence xmlns="jabber:client" type="unavailable" from="${module}@${domain}/pyobs"/>`),
    enter: (module) => socket!.send(`<presence xmlns="jabber:client" from="${module}@${domain}/pyobs"/>`),
  }
}
