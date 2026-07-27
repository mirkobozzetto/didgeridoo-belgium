/// <reference path="../pb_data/types.d.ts" />

// Un refus sans motif serait invisible pour l'organisateur : on le bloque,
// y compris depuis l'admin UI.
onRecordUpdateRequest((e) => {
  if (e.record.get("status") === "rejected" && !e.record.get("rejection_reason")) {
    throw new BadRequestError("Motif de refus obligatoire")
  }
  e.next()
}, "events")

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
}, "events")
onRecordUpdateRequest((e) => {
  const unsafe = /<\s*(script|iframe|object|embed|form|style|link|meta|base|svg|math)\b/i
  const html = e.record.get("description")
  if (typeof html === "string" && unsafe.test(html)) {
    throw new BadRequestError("Description : balise non autorisée")
  }
  e.next()
}, "events")
