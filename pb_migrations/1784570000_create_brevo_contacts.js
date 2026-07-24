/// <reference path="../pb_data/types.d.ts" />

// Copie de secours des contacts Brevo (sync quotidienne côté serveur).
// Lecture/écriture superuser uniquement : rien n'est exposé publiquement.
migrate((app) => {
  const contacts = new Collection({
    name: "brevo_contacts",
    type: "base",
    fields: [
      { name: "email", type: "email", required: true },
      { name: "attributes", type: "json" },
      { name: "list_ids", type: "json" },
      { name: "blacklisted", type: "bool" },
      { name: "synced_at", type: "date" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_brevo_contacts_email ON brevo_contacts (email)",
    ],
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
  })

  app.save(contacts)
}, (app) => {
  app.delete(app.findCollectionByNameOrId("brevo_contacts"))
})
