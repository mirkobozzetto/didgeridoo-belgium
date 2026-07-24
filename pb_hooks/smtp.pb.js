/// <reference path="../pb_data/types.d.ts" />
// À chaque démarrage (pas en migration) : les réglages suivent les variables
// d'environnement sans dépendre de l'ordre d'application des migrations.
onBootstrap((e) => {
  e.next()

  const settings = e.app.settings()
  // Le nom de marque est le domaine : c'est ce que porte le lockup du site,
  // et c'est ce qui doit s'afficher dans la boîte de réception.
  settings.meta.appName = "didgeridoo.top"
  settings.meta.appURL = $os.getenv("APP_URL") || "https://didgeridoo.top"
  settings.meta.senderName = "didgeridoo.top"
  settings.meta.senderAddress =
    $os.getenv("SMTP_SENDER") || "didgeridoo@mirko.re"

  const smtpPassword = $os.getenv("SMTP_PASSWORD")
  if (smtpPassword) {
    settings.smtp.enabled = true
    settings.smtp.host = $os.getenv("SMTP_HOST") || "smtp-relay.brevo.com"
    settings.smtp.port = parseInt($os.getenv("SMTP_PORT") || "587", 10)
    settings.smtp.username = $os.getenv("SMTP_USERNAME") || ""
    settings.smtp.password = smtpPassword
  }

  e.app.save(settings)
})
