// Copie de secours des contacts Brevo dans la collection Pocketbase
// brevo_contacts : la vraie base des inscrits vit chez Brevo, cette photo
// quotidienne part dans le backup GCS de pb_data.

const POCKETBASE_URL = process.env.POCKETBASE_URL ?? 'http://localhost:8090'
const BREVO_API_KEY = process.env.BREVO_API_KEY ?? ''
const PB_ADMIN_EMAIL = process.env.POCKETBASE_ADMIN_EMAIL ?? ''
const PB_ADMIN_PASSWORD = process.env.POCKETBASE_ADMIN_PASSWORD ?? ''

const PAGE_SIZE = 500

type BrevoContact = {
  email: string
  attributes?: Record<string, unknown>
  listIds?: number[]
  emailBlacklisted?: boolean
}

async function pbAdminToken(): Promise<string> {
  const res = await fetch(
    `${POCKETBASE_URL}/api/collections/_superusers/auth-with-password`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        identity: PB_ADMIN_EMAIL,
        password: PB_ADMIN_PASSWORD,
      }),
    },
  )
  if (!res.ok) throw new Error(`auth superuser Pocketbase: ${res.status}`)
  const json = (await res.json()) as { token: string }
  return json.token
}

async function fetchBrevoPage(offset: number): Promise<BrevoContact[]> {
  const res = await fetch(
    `https://api.brevo.com/v3/contacts?limit=${PAGE_SIZE}&offset=${offset}`,
    { headers: { 'api-key': BREVO_API_KEY } },
  )
  if (!res.ok) throw new Error(`Brevo contacts: ${res.status}`)
  const json = (await res.json()) as { contacts?: BrevoContact[] }
  return json.contacts ?? []
}

async function upsertContact(
  token: string,
  contact: BrevoContact,
): Promise<void> {
  const body = JSON.stringify({
    email: contact.email,
    attributes: contact.attributes ?? {},
    list_ids: contact.listIds ?? [],
    blacklisted: contact.emailBlacklisted ?? false,
    synced_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
  })
  const headers = {
    'content-type': 'application/json',
    Authorization: token,
  }

  const filter = encodeURIComponent(`email='${contact.email}'`)
  const found = await fetch(
    `${POCKETBASE_URL}/api/collections/brevo_contacts/records?filter=${filter}&perPage=1`,
    { headers },
  )
  const existing = found.ok
    ? ((await found.json()) as { items?: { id: string }[] }).items?.[0]
    : undefined

  const res = existing
    ? await fetch(
        `${POCKETBASE_URL}/api/collections/brevo_contacts/records/${existing.id}`,
        { method: 'PATCH', headers, body },
      )
    : await fetch(`${POCKETBASE_URL}/api/collections/brevo_contacts/records`, {
        method: 'POST',
        headers,
        body,
      })
  if (!res.ok) throw new Error(`upsert ${contact.email}: ${res.status}`)
}

export async function runBrevoBackup(): Promise<void> {
  if (!BREVO_API_KEY || !PB_ADMIN_EMAIL || !PB_ADMIN_PASSWORD) {
    console.error(
      'Backup Brevo ignoré : BREVO_API_KEY / POCKETBASE_ADMIN_EMAIL / POCKETBASE_ADMIN_PASSWORD manquant',
    )
    return
  }

  const token = await pbAdminToken()
  let offset = 0
  let total = 0
  let errors = 0

  for (;;) {
    const page = await fetchBrevoPage(offset)
    if (page.length === 0) break
    for (const contact of page) {
      if (!contact.email) continue
      try {
        await upsertContact(token, contact)
        total++
      } catch (err) {
        errors++
        console.error('Backup Brevo, contact en échec:', err)
      }
    }
    if (page.length < PAGE_SIZE) break
    offset += PAGE_SIZE
  }

  console.log(
    `Backup Brevo : ${total} contacts synchronisés, ${errors} erreurs`,
  )
}
