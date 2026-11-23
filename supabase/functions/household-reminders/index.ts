import { ApplicationServer, importVapidKeys } from 'jsr:@negrel/webpush@0.5.0'
const url = Deno.env.get('SUPABASE_URL')!
async function rpc(fn: string, body: object = {}) {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const r = await fetch(url + '/rest/v1/rpc/bytovka_' + fn, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Error('Reminder queue RPC ' + r.status)
  const text = await r.text()
  return text ? JSON.parse(text) : null
}
Deno.serve(async (req) => {
  const secret = Deno.env.get('BYTOVKA_PUSH_WORKER_KEY')
  if (
    req.method !== 'POST' ||
    !secret ||
    req.headers.get('X-Worker-Key') !== secret
  )
    return new Response(null, { status: 403 })
  const keys = Deno.env.get('BYTOVKA_VAPID')
  if (!keys) return new Response(null, { status: 503 })
  const server = await ApplicationServer.new({
    contactInformation: 'https://github.com/zaitsevpavel/bytovka',
    vapidKeys: await importVapidKeys(JSON.parse(keys)),
  })
  const jobs = await rpc('due')
  let sent = 0,
    failed = 0
  await Promise.all(
    jobs.map(async (j: any) => {
      try {
        const sub = server.subscribe(j.subscription)
        await sub.pushTextMessage(
          JSON.stringify({
            title:
              j.kind === 'overdue'
                ? 'Срок дела прошёл'
                : j.kind === 'due'
                  ? 'Срок через полчаса'
                  : 'Напоминание о деле',
            body: j.title,
            task: j.task,
            tag: j.notice,
          }),
          { ttl: 900 },
        )
        await rpc('delivered', {
          device: j.device,
          notice: j.notice,
          outcome: 'sent',
        })
        sent++
      } catch (e) {
        failed++
        const status = (e as { response?: Response }).response?.status
        if (status === 404 || status === 410)
          await rpc('delivered', {
            device: j.device,
            notice: j.notice,
            outcome: 'gone',
          })
      }
    }),
  )
  return Response.json(
    { claimed: jobs.length, sent, failed },
    { headers: { 'Cache-Control': 'no-store' } },
  )
})
