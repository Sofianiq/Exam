import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handle, keysFrom, message, newKeys, run, when, type Item } from './index'

// هاتف تجريبي يفك التشفير بشيفرة مستقلة (node:crypto) كما في RFC 8291
function phone() {
  const ec = createECDH('prime256v1')
  const pub = ec.generateKeys()
  const auth = randomBytes(16)
  const mac = (k: Buffer, ...d: Buffer[]) => createHmac('sha256', k).update(Buffer.concat(d)).digest()
  const one = Buffer.from([1])
  const open = (b: Buffer) => {
    const [salt, size, theirs, data] = [b.subarray(0, 16), b.readUInt32BE(16), b.subarray(21, 21 + b[20]), b.subarray(21 + b[20])]
    expect(size).toBeGreaterThanOrEqual(data.length)
    const ikm = mac(mac(auth, ec.computeSecret(theirs)), Buffer.from('WebPush: info\0'), pub, theirs, one)
    const prk = mac(salt, ikm)
    const d = createDecipheriv('aes-128-gcm', mac(prk, Buffer.from('Content-Encoding: aes128gcm\0'), one).subarray(0, 16), mac(prk, Buffer.from('Content-Encoding: nonce\0'), one).subarray(0, 12))
    d.setAuthTag(data.subarray(-16))
    const out = Buffer.concat([d.update(data.subarray(0, -16)), d.final()])
    expect(out.at(-1)).toBe(2)
    return JSON.parse(out.subarray(0, -1).toString())
  }
  return { p256dh: pub.toString('base64url'), auth: auth.toString('base64url'), open }
}
const env = { url: 'https://db.test', service: ['sb_secret_a'], site: ['sb_publishable_env'] }
const ann = (o: object): NonNullable<Item['a']> => ({ id: '11111111-2222-3333-4444-555555555555', kind: 'general', level: 'info', title: 'عنوان', body: '', revision: 1, ...o }) as never

afterEach(() => vi.unstubAllGlobals())

describe('push message', () => {
  it('says when in the words of the portal', () => {
    expect(when({ d: '2027-01-02', t: '09:00' })).toBe('السبت 2 كانون الثاني، الساعة 9:00 صباحاً')
    expect(when({ d: '2027-01-05', t: '12:30' })).toBe('الثلاثاء 5 كانون الثاني، الساعة 12:30 ظهراً')
    expect(when({ d: '2027-01-05', t: '15:05' })).toMatch('3:05 مساءً')
    expect(when({ d: '2027-01-05' })).toBe('الثلاثاء 5 كانون الثاني')
  })
  it('names the next exam, a new date, and a postponement', () => {
    const e = { d: '2027-01-02', t: '09:00', name: 'باطنية', place: 'قاعة 2' }
    const later = { d: '2027-01-05', t: '09:00', name: 'جراحة' }
    expect(message(ann({ kind: 'exams', title: 'الجدول', exams: [e, later] }))).toMatchObject({ title: 'الجدول', body: 'الامتحان القادم: باطنية، السبت 2 كانون الثاني، الساعة 9:00 صباحاً، قاعة 2.', url: './#/exams' })
    expect(message(ann({ kind: 'exams', title: 'الجدول', revision: 2, exams: [{ ...e, off: true }, { ...later, was: { d: '2027-01-04' } }] }))).toMatchObject({ title: 'تعديل: الجدول', body: 'أُجّل امتحان باطنية إلى إشعار آخر.\nتغيّر موعد جراحة: الثلاثاء 5 كانون الثاني، الساعة 9:00 صباحاً.' })
    expect(message(ann({ kind: 'exams', revision: 2, exams: [later] })).body).toMatch('الامتحان القادم: جراحة')
  })
  it('shortens a long text at a word, and marks what is urgent', () => {
    const m = message(ann({ level: 'urgent', body: 'كلمة '.repeat(80) }))
    expect(m.title).toBe('عاجل: عنوان')
    expect(m.body.length).toBeLessThanOrEqual(161)
    expect(m.body).toMatch(/كلمة…$/)
    expect(message(ann({ kind: 'event', when: { d: '2027-01-02', place: 'القاعة الكبرى' } })).body).toBe('السبت 2 كانون الثاني، القاعة الكبرى')
    expect(message(null).tag).toBe('test')
  })
})

describe('push sending', () => {
  it('encrypts to the phone, signs for its service, and reports every outcome', async () => {
    const keys = await newKeys()
    const phones = Array.from({ length: 5 }, phone)
    const status = [201, 410, 503, 400, 0]
    const items: Item[] = phones.map((p, i) => ({ id: i + 1, endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, p256dh: p.p256dh, auth: p.auth, a: ann({ title: `إعلان ${i}` }) }))
    const got: { headers: Record<string, string>; text: unknown }[] = []
    let claims = 0
    let report: unknown
    vi.stubGlobal('fetch', async (u: string, o: { headers: Record<string, string>; body: string | Uint8Array }) => {
      if (u.endsWith('/push_claim')) return Response.json({ items: claims++ ? [] : items, keys, more: false })
      if (u.endsWith('/push_report')) return ((report = JSON.parse(o.body as string).p), new Response(null, { status: 204 }))
      const i = Number(u.split('/').at(-1))
      got[i] = { headers: o.headers, text: phones[i].open(Buffer.from(o.body as Uint8Array)) }
      if (!status[i]) throw new TypeError('network')
      return new Response(null, { status: status[i] })
    })
    expect(await run(env)).toEqual({ ok: 1, gone: 1, retry: 2, fail: 1, more: false })
    expect((report as { id: number; r: string }[]).sort((a, b) => a.id - b.id).map((x) => x.r)).toEqual(['ok', 'gone', 'retry', 'fail', 'retry'])
    expect(got[0].text).toMatchObject({ title: 'إعلان 0', tag: '11111111-2222-3333-4444-555555555555' })
    expect(got[0].headers.Topic).toMatch(/^[\w-]{1,32}$/)
    const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(got[0].headers.Authorization)!
    expect(k).toBe(keys.public)
    const [h, c, s] = t.split('.')
    expect(JSON.parse(Buffer.from(c, 'base64url').toString())).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: env.url })
    const raw = Buffer.from(k, 'base64url')
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } })
    expect(verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true)
  })

  it('sends in portions, and asks the database to wake it for the rest', async () => {
    const keys = await newKeys()
    const p = phone()
    let left = 450
    const calls: string[] = []
    const claims: unknown[] = []
    vi.stubGlobal('fetch', async (u: string, o: { body: string }) => {
      const fn = u.split('/').at(-1)!
      if (!u.includes('/rpc/')) return new Response(null, { status: 201 })
      calls.push(fn)
      if (fn !== 'push_claim') return new Response(null, { status: 204 })
      claims.push(JSON.parse(o.body))
      const n = Math.min(left, 100)
      left -= n
      return Response.json({ keys, more: left > 0, items: Array.from({ length: n }, (_, id) => ({ id, endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: p.p256dh, auth: p.auth, a: ann({}) })) })
    })
    // حد زمن المعالج في Supabase ثانيتان لكل تشغيل
    expect(await run(env)).toMatchObject({ ok: 200, more: true })
    expect(calls).toEqual(['push_claim', 'push_report', 'push_claim', 'push_report', 'push_tick'])
    expect(await run(env, true)).toMatchObject({ ok: 200, more: true })
    expect(await run(env)).toMatchObject({ ok: 50, more: false })
    expect(claims[0]).toEqual({ p_limit: 100, p_tick: false, p_version: expect.any(Number) })
    expect(claims[2]).toMatchObject({ p_tick: true })
  })

  it('reads the new named keys and the old single ones', () => {
    expect(keysFrom('{"mobile":"sb_secret_b","default":"sb_secret_a"}', 'eyJold')).toEqual(['sb_secret_a', 'sb_secret_b', 'eyJold'])
    expect(keysFrom(undefined, 'eyJold')).toEqual(['eyJold'])
    expect(keysFrom('sb_secret_plain', undefined)).toEqual([])
    expect(keysFrom('{}', '')).toEqual([])
  })

  it('sends a new key in apikey only, and skips a disabled one', async () => {
    const sent: Record<string, string>[] = []
    vi.stubGlobal('fetch', async (_: string, o: { headers: Record<string, string> }) => (sent.push(o.headers), o.headers.apikey === 'eyJgood' ? Response.json({ items: [], keys: null, more: false }) : Response.json({ message: 'disabled' }, { status: 401 })))
    await run({ ...env, service: ['sb_secret_off', 'eyJgood'] })
    expect(sent[0]).not.toHaveProperty('Authorization')
    expect(sent[1]).toMatchObject({ apikey: 'eyJgood', Authorization: 'Bearer eyJgood' })
    await expect(run({ ...env, service: ['sb_secret_off'] })).rejects.toThrow('401')
    await expect(run({ ...env, service: [] })).rejects.toThrow('مفتاح')
  })

  it('sets the keys up for the managers only, and never returns them', async () => {
    const calls: [string, Record<string, string>, Record<string, unknown>][] = []
    let manager: boolean | null = false
    vi.stubGlobal('fetch', async (u: string, o: { headers: Record<string, string>; body: string }) => (calls.push([u.split('/').at(-1)!, o.headers, JSON.parse(o.body)]), u.endsWith('can_manage') ? (manager == null ? Response.json({ message: 'x' }, { status: 500 }) : Response.json(manager)) : new Response(null, { status: 204 })))
    const setup = (h: Record<string, string> = { Authorization: 'Bearer user', apikey: 'sb_publishable_site' }) => handle(new Request('https://db.test/functions/v1/push', { method: 'POST', headers: h, body: '{"action":"setup"}' }), env)
    // بلا هوية، أو بمفتاح الواجهة مكان الهوية: لا يُسأل أحد
    expect((await setup({})).status).toBe(403)
    expect((await setup({ Authorization: 'Bearer sb_publishable_site', apikey: 'sb_publishable_site' })).status).toBe(403)
    expect(calls).toEqual([])
    expect((await setup()).status).toBe(403)
    expect(calls.map((c) => c[0])).toEqual(['portal_can_manage'])
    expect(calls[0][1]).toMatchObject({ apikey: 'sb_publishable_site', Authorization: 'Bearer user' })
    // عطل ليس رفضاً: يُذكر سببه
    manager = null
    const down = await setup()
    expect([down.status, await down.text()]).toEqual([500, expect.stringMatching('تعذر الربط: portal_can_manage: 500')])
    manager = true
    const r = await setup()
    expect(await r.text()).toBe('{"ok":true}')
    const [fn, headers, saved] = calls.at(-1)!
    expect(fn).toBe('push_setup')
    expect(headers).toMatchObject({ apikey: 'sb_secret_a' })
    expect(headers).not.toHaveProperty('Authorization')
    expect(saved).toMatchObject({ p_public: expect.stringMatching(/^[\w-]{87}$/), p_auth: 'sb_publishable_site', p_url: 'https://db.test/functions/v1/push' })
    expect((await handle(new Request('https://db.test', { method: 'OPTIONS' }), env)).headers.get('Access-Control-Allow-Headers')).toMatch('apikey')
  })
})
