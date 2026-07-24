/// <reference path="../pb_data/types.d.ts" />

// Coupe l'alerte « connexion depuis un nouvel appareil » de PocketBase.
// Derrière le proxy /pb/*, toutes les requêtes portent l'IP du serveur et le
// même user-agent : l'alerte ne distingue aucun appareil réel. Elle n'apporte
// donc pas de signal, mais consomme le quota d'envoi SMTP à chaque connexion.
// Les deux collections d'auth sont concernées : chaque connexion superuser
// déclenchait aussi son alerte.
const AUTH_COLLECTIONS = ["users", "_superusers"]

migrate(
  (app) => {
    for (const name of AUTH_COLLECTIONS) {
      const collection = app.findCollectionByNameOrId(name)
      collection.authAlert.enabled = false
      app.save(collection)
    }
  },
  (app) => {
    for (const name of AUTH_COLLECTIONS) {
      const collection = app.findCollectionByNameOrId(name)
      collection.authAlert.enabled = true
      app.save(collection)
    }
  },
)
