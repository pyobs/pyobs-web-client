import { randomUUID } from 'node:crypto'
import type { Page, WebSocketRoute } from '@playwright/test'

// A WebSocket that plays the part of an XMPP server: login, resource binding, and log events of modules.

export type XmppMock = {
  log: (module: string, data: { time: string; level: string; filename?: string; line?: number; message: string }, uuid?: string) => void
  // The connection is lost.
  drop: () => void
}

// Which accounts are connected right now.
export const online = new Set<string>()

export async function mockXmpp(page: Page, domain: string): Promise<XmppMock> {
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(`wss://${domain}/ws`, (ws) => {
    socket = ws
    let user = ''
    ws.onMessage((raw) => {
      const text = String(raw)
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
      } else if (text.startsWith('<close')) {
        online.delete(user)
        ws.send('<close xmlns="urn:ietf:params:xml:ns:xmpp-framing"/>')
        ws.close()
      }
    })
    ws.onClose(() => online.delete(user))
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
  }
}
