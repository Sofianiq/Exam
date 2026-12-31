// وظيفة Supabase باسم push: ترسل إشعارات إعلانات الطلبة إلى الهواتف التي وافق أصحابها (الإصدار 22 من قاعدة البيانات).
// النشر: Supabase ← Edge Functions ← Deploy a new function ← Via Editor ← الاسم push ← لصق هذا الملف كاملاً ← Deploy function.
// لا سر في هذا الملف: المفتاحان يولَّدان هنا أول مرة ويُحفظان في قاعدة البيانات وحدها، ونص الإشعار مشفّر لهاتف صاحبه (RFC 8291).

type Bytes = Uint8Array<ArrayBuffer>
const enc = new TextEncoder()
export const b64 = (b: ArrayBuffer | Bytes) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...p: Bytes[]): Bytes => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0))
  p.reduce((at, x) => (out.set(x, at), at + x.length), 0)
  return out
}

// ---------- ما يُكتب في الإشعار ----------
interface Exam {
  d: string
  t?: string
  off?: boolean
  name: string
  place?: string
  was?: { d: string; t?: string }
}
export interface Item {
  id: number
  endpoint: string
  p256dh: string
  auth: string
  /** null: إشعار تجريبي */
  a: { id: string; kind: 'general' | 'event' | 'exams'; level: string; title: string; body: string; revision: number; when?: { d: string; t?: string; place?: string } | null; exams?: Exam[] | null } | null
}
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']
export function when(w: { d: string; t?: string | null }): string {
  const day = `${DAYS[new Date(`${w.d}T00:00:00Z`).getUTCDay()]} ${Number(w.d.slice(8))} ${MONTHS[Number(w.d.slice(5, 7)) - 1]}`
  if (!w.t) return day
  const h = Number(w.t.slice(0, 2))
  return `${day}، الساعة ${h % 12 || 12}:${w.t.slice(3)} ${h < 12 ? 'صباحاً' : h === 12 ? 'ظهراً' : 'مساءً'}`
}
/** عنوان الإشعار ونصه والصفحة التي يفتحها. الجدول: ما تغيّر على هذا الطالب، وإلا فامتحانه القادم */
export function message(a: Item['a']) {
  if (!a) return { title: 'إشعار تجريبي', body: 'وصل الإشعار إلى هذا الهاتف. هكذا تصل إعلانات الكلية.', url: './', tag: 'test' }
  const edited = a.revision > 1
  const base = { url: a.kind === 'exams' ? './#/exams' : `./#/news/${a.id}`, tag: a.id }
  const head = `${a.level === 'urgent' ? 'عاجل: ' : ''}${edited ? 'تعديل: ' : ''}${a.title}`
  if (a.kind === 'exams') {
    const list = a.exams ?? []
    const off = edited && list.find((e) => e.off)
    const moved = edited && list.find((e) => e.was && !e.off)
    const next = list.find((e) => !e.off)
    const line = (e: Exam) => `${when(e)}${e.place ? `، ${e.place}` : ''}`
    const body = [off && `أُجّل امتحان ${off.name} إلى إشعار آخر.`, moved && `تغيّر موعد ${moved.name}: ${line(moved)}.`, !off && !moved && next && `الامتحان القادم: ${next.name}، ${line(next)}.`].filter(Boolean).join('\n')
    return { ...base, title: head, body }
  }
  const text = a.body.replace(/\s+/g, ' ').trim()
  const short = text.length > 160 ? `${text.slice(0, 160).replace(/\s\S*$/, '')}…` : text
  return { ...base, title: head, body: a.when ? [when(a.when), a.when.place].filter(Boolean).join('، ') : short }
}

// ---------- التشفير والتوقيع ----------
const EC = { name: 'ECDH', namedCurve: 'P-256' }
async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, size: number): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, size * 8))
}
/** المحتوى مشفّراً للهاتف وحده: aes128gcm كما في RFC 8291 وRFC 8188 */
export async function encrypt(text: string, p256dh: string, auth: string): Promise<Bytes> {
  const device = unb64(p256dh)
  const mine = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', device, EC, false, []) }, mine.privateKey, 256))
  const ikm = await hkdf(shared, unb64(auth), join(enc.encode('WebPush: info\0'), device, pub), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12)
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, body)
}
export interface Keys {
  public: string
  private: string
}
export async function newKeys(): Promise<Keys> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  return { public: b64(await crypto.subtle.exportKey('raw', k.publicKey)), private: (await crypto.subtle.exportKey('jwk', k.privateKey)).d! }
}
/** توقيع المرسِل لكل خدمة إشعارات (VAPID، RFC 8292) */
export async function vapid(origin: string, sub: string, keys: Keys): Promise<string> {
  const p = unb64(keys.public)
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(p.slice(1, 33)), y: b64(p.slice(33)), d: keys.private }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)))
  const data = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub })}`
  return `vapid t=${data}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(data)))}, k=${keys.public}`
}

// ---------- قاعدة البيانات ----------
/** رقم هذه الشيفرة: يخبر نظام اللجنة إن كانت المنشورة أقدم من التي معه */
const VERSION = 1
export interface Env {
  url: string
  /** مفاتيح الخدمة بالترتيب، ومفاتيح الواجهة: قد تكون الجديدة أو القديمة هي العاملة في المشروع */
  service: string[]
  site: string[]
}
/** المفاتيح الجديدة قاموس بأسمائها {"default": "sb_secret_…"}، والقديمة قيمة واحدة. الجديدة أولاً */
export function keysFrom(named?: string, legacy?: string): string[] {
  let all: unknown[] = []
  try {
    const o = JSON.parse(named || '{}') as Record<string, unknown>
    all = [o.default, ...Object.values(o)]
  } catch {
    /* ليست قاموساً: تبقى القديمة */
  }
  return [...new Set([...all, legacy])].filter((k): k is string => typeof k === 'string' && k !== '')
}
/** يستدعي دالة في قاعدة البيانات بمفتاح الخدمة، أو بهوية مستخدم (as) */
async function rpc(env: Env, fn: string, args: unknown, as?: { key: string; user: string }) {
  let r: Response | null = null
  let text = ''
  for (const key of as ? [as.key] : env.service) {
    // المفتاح الجديد ليس JWT: مكانه apikey وحده
    const bearer = as?.user ?? (key.startsWith('eyJ') ? key : null)
    r = await fetch(`${env.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, ...(bearer && { Authorization: `Bearer ${bearer}` }), 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
    text = await r.text()
    // مفتاح موقوف في المشروع: يُجرَّب ما بعده
    if (r.status !== 401) break
  }
  if (!r) throw new Error('لا مفتاح خدمة في بيئة الوظيفة')
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

// ---------- الإرسال ----------
/** ok قبلته خدمة الإشعارات، gone أُلغي الاشتراك، retry عطل مؤقت، fail لا يُعاد */
async function send(x: Item, sign: (origin: string) => Promise<string>): Promise<'ok' | 'gone' | 'retry' | 'fail'> {
  try {
    const m = message(x.a)
    const r = await fetch(x.endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
      headers: {
        Authorization: await sign(new URL(x.endpoint).origin),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high',
        // تعديل يصل إلى هاتف كان مغلقاً يحل محل ما قبله
        Topic: m.tag.replace(/-/g, '').slice(0, 32),
      },
      body: await encrypt(JSON.stringify(m), x.p256dh, x.auth),
    })
    await r.body?.cancel()
    if (r.ok) return 'ok'
    if (r.status === 404 || r.status === 410) return 'gone'
    return r.status === 429 || r.status >= 500 ? 'retry' : 'fail'
  } catch {
    return 'retry'
  }
}
const BATCH = 100
/** في التشغيل الواحد: حد Supabase ثانيتان من زمن المعالج، والبقية في تشغيل يليه */
const MOST = 200
/** tick: الطلب من قاعدة البيانات نفسها، فتعرف أن طريقها إلى الوظيفة مفتوح */
export async function run(env: Env, tick = false) {
  const total = { ok: 0, gone: 0, retry: 0, fail: 0, more: false }
  const signed = new Map<string, Promise<string>>()
  for (let n = 0; n < MOST; n += BATCH) {
    const { items, keys, more } = (await rpc(env, 'push_claim', { p_limit: BATCH, p_tick: tick, p_version: VERSION })) as { items: Item[]; keys: Keys; more: boolean }
    total.more = more
    if (!items.length) break
    const sign = (o: string) => signed.get(o) ?? (signed.set(o, vapid(o, env.url, keys)), signed.get(o)!)
    const done: { id: number; r: 'ok' | 'gone' | 'retry' | 'fail' }[] = []
    const queue = [...items]
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        for (let x = queue.shift(); x; x = queue.shift()) done.push({ id: x.id, r: await send(x, sign) })
      }),
    )
    done.forEach((d) => total[d.r]++)
    await rpc(env, 'push_report', { p: done })
  }
  // ما بقي: توقظ قاعدة البيانات الوظيفة من جديد. وإن لم تستطع فالواجهة تعيد الطلب
  if (total.more) await rpc(env, 'push_tick', {}).catch(() => undefined)
  return total
}

// ---------- الطلبات ----------
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
interface Runtime {
  EdgeRuntime?: { waitUntil(p: Promise<unknown>): void }
  Deno?: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }
}
const { EdgeRuntime: edge, Deno: deno } = globalThis as Runtime

export async function handle(req: Request, env: Env): Promise<Response> {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  const { action } = (await req.json().catch(() => ({}))) as { action?: string }
  if (action === 'setup') {
    try {
      // قاعدة البيانات تقرر من المستخدم: مدير النظام أو العميد وحدهما
      const user = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '')
      const key = req.headers.get('apikey') || env.site[0] || ''
      if (!user || user === key || (await rpc(env, 'portal_can_manage', {}, { key, user })) !== true) return reply({ error: 'ربط الإشعارات من صلاحية مدير النظام أو العميد فقط' }, 403)
      const k = await newKeys()
      await rpc(env, 'push_setup', { p_public: k.public, p_private: k.private, p_url: `${env.url}/functions/v1/push`, p_auth: key, p_version: VERSION })
      return reply({ ok: true })
    } catch (e) {
      console.error(e)
      return reply({ error: `تعذر الربط: ${(e as Error).message}` }, 500)
    }
  }
  // ترسل ما في الطابور وحده، فلا ضرر من أي استدعاء
  const work = run(env, action === 'tick')
  // يكتمل الإرسال وإن أُغلقت الصفحة التي طلبته
  edge?.waitUntil(work.catch(() => undefined))
  try {
    // قاعدة البيانات لا تنتظر الرد إلا ثواني
    if (edge && action === 'tick') return reply({ ok: 0 }, 202)
    return reply(await work)
  } catch (e) {
    console.error(e)
    return reply({ error: 'تعذر إرسال الإشعارات' }, 500)
  }
}

if (deno) {
  const v = (k: string) => deno.env.get(k)
  const env: Env = { url: v('SUPABASE_URL') ?? '', service: keysFrom(v('SUPABASE_SECRET_KEYS'), v('SUPABASE_SERVICE_ROLE_KEY')), site: keysFrom(v('SUPABASE_PUBLISHABLE_KEYS'), v('SUPABASE_ANON_KEY')) }
  deno.serve((r) => handle(r, env))
}
