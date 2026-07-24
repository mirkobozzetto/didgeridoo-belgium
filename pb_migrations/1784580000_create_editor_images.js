/// <reference path="../pb_data/types.d.ts" />

// Images insérées dans le rich text (description events/annonces). L'upload
// exige un compte connecté (comme les formulaires) ; la lecture est publique
// pour que l'image s'affiche sur les fiches. Les noms de fichiers sont
// aléatoires et la collection n'est pas listable : pas d'énumération.
migrate((app) => {
  const images = new Collection({
    name: "editor_images",
    type: "base",
    fields: [
      {
        name: "image",
        type: "file",
        required: true,
        maxSelect: 1,
        maxSize: 5242880,
        mimeTypes: ["image/jpeg", "image/png", "image/webp"],
      },
      { name: "created", type: "autodate", onCreate: true },
    ],
    listRule: null,
    viewRule: "",
    createRule: '@request.auth.id != ""',
    updateRule: null,
    deleteRule: null,
  })

  app.save(images)
}, (app) => {
  app.delete(app.findCollectionByNameOrId("editor_images"))
})
