/// <reference path="../pb_data/types.d.ts" />

// Un refus sans motif serait invisible pour l'auteur : on le bloque.
onRecordUpdateRequest((e) => {
  if (e.record.get("status") === "rejected" && !e.record.get("rejection_reason")) {
    throw new BadRequestError("Motif de refus obligatoire")
  }
  e.next()
}, "annonces")

// Défense en profondeur : le rendu sanitize côté client, mais un POST direct à
// l'API stockerait le HTML brut. On rejette les balises exécutables qui
// n'apparaissent jamais dans une description légitime (le texte tapé est échappé
// par l'éditeur). Les attributs dangereux restent neutralisés au rendu.
// La regex vit DANS le gestionnaire : Pocketbase exécute chaque handler dans un
// contexte JS isolé, une constante du fichier y serait introuvable.
onRecordCreateRequest((e) => {
  const unsafe = /<\s*(script|iframe|object|embed|form|style|link|meta|base|svg|math)\b/i
  const html = e.record.get("description")
  if (typeof html === "string" && unsafe.test(html)) {
    throw new BadRequestError("Description : balise non autorisée")
  }
  e.next()
}, "annonces")
onRecordUpdateRequest((e) => {
  const unsafe = /<\s*(script|iframe|object|embed|form|style|link|meta|base|svg|math)\b/i
  const html = e.record.get("description")
  if (typeof html === "string" && unsafe.test(html)) {
    throw new BadRequestError("Description : balise non autorisée")
  }
  e.next()
}, "annonces")

// La publication pose published_at + expiration à J+60, quel que soit le
// client (admin UI ou API) : la date ne dépend jamais du navigateur.
// Les durées sont redéclarées dans chaque gestionnaire : Pocketbase les exécute
// dans un contexte JS isolé, une constante du fichier y serait introuvable.
onRecordUpdateRequest((e) => {
  const DAY_MS = 24 * 60 * 60 * 1000
  const wasPublished = e.record.original().get("status") === "published"
  if (e.record.get("status") === "published" && !wasPublished) {
    const now = new Date()
    const expires = new Date(now.getTime() + 60 * DAY_MS)
    e.record.set("published_at", now.toISOString())
    e.record.set("expires_at", expires.toISOString())
  }
  e.next()
}, "annonces")

// Renouvellement par l'auteur : repart pour 60 jours sans re-modération. Passe
// par une route dédiée car une règle PocketBase ne peut pas calculer de date.
// Ouvert seulement après 15 jours en ligne (ou une fois expirée) : prolonger le
// premier jour n'aurait aucun sens, et le passage de l'auteur vaut confirmation
// que l'annonce est toujours d'actualité.
routerAdd(
  "POST",
  "/api/annonces/{id}/renouveler",
  (e) => {
    const DAY_MS = 24 * 60 * 60 * 1000
    const TOTAL_DAYS = 60
    const LOCKED_DAYS = 15
    const record = e.app.findRecordById("annonces", e.request.pathValue("id"))
    // L'admin prolonge n'importe quand : c'est lui qui rattrape les annonces
    // sans auteur. L'auteur, lui, attend ses 15 jours en ligne.
    const isAdmin = e.auth.collection().name === "_superusers"
    if (!isAdmin && record.get("author") !== e.auth.id) {
      throw new ForbiddenError("Cette annonce ne t'appartient pas")
    }
    if (record.get("status") !== "published") {
      throw new BadRequestError("Seule une annonce publiée se renouvelle")
    }
    const remainingMs =
      new Date(record.get("expires_at")).getTime() - Date.now()
    if (!isAdmin && remainingMs > (TOTAL_DAYS - LOCKED_DAYS) * DAY_MS) {
      throw new BadRequestError(
        "Prolongation possible après 15 jours en ligne",
      )
    }
    const expires = new Date(Date.now() + TOTAL_DAYS * DAY_MS)
    record.set("expires_at", expires.toISOString())
    e.app.save(record)
    return e.json(200, { ok: true, expires_at: record.get("expires_at") })
  },
  $apis.requireAuth("users", "_superusers"),
)
