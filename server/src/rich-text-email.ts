// Convertit le HTML de l'éditeur riche (TipTap, côté admin) en HTML posable
// dans un e-mail : allowlist stricte + styles inline. Les clients mail
// (Outlook surtout) ignorent les feuilles de style, donc chaque balise porte
// son style. HTMLRewriter est le parseur natif de Bun : pas de dépendance et,
// contrairement à une regex, il comprend vraiment le balisage.

// Doit rester aligné sur la palette curée de web/src/lib/sanitize.ts : le
// contenu vient du même éditeur, l'e-mail ne doit pas élargir ce qui est permis.
const TEXT_COLORS = new Set(['#1c1917', '#57534e', '#ea580c', '#c2410c'])
const HIGHLIGHT_COLORS = new Set(['#ffedd5', '#f5f5f4', '#c9a10a', '#ef3340'])

const FONT = 'Helvetica,Arial,sans-serif'
const TEXT = '#292524'
const MUTED = '#78716c'
const ACCENT = '#ea580c'
const ACCENT_SOFT = '#fed7aa'

// Styles inline par balise. Une balise absente de cette table est dépliée
// (contenu conservé, balise retirée) ; les balises exécutables sont supprimées
// avec leur contenu (voir DROP_WITH_CONTENT).
const STYLES: Record<string, string> = {
  p: `margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:1.6;color:${TEXT};`,
  h2: `margin:20px 0 8px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:700;color:${TEXT};`,
  h3: `margin:16px 0 8px;font-family:${FONT};font-size:17px;line-height:1.35;font-weight:700;color:${TEXT};`,
  ul: `margin:0 0 12px;padding-left:22px;font-family:${FONT};font-size:16px;line-height:1.6;color:${TEXT};`,
  ol: `margin:0 0 12px;padding-left:22px;font-family:${FONT};font-size:16px;line-height:1.6;color:${TEXT};`,
  li: `margin:4px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:${TEXT};`,
  blockquote: `margin:12px 0;padding:2px 0 2px 12px;border-left:3px solid ${ACCENT_SOFT};font-family:${FONT};font-size:16px;line-height:1.6;font-style:italic;color:${MUTED};`,
  strong: 'font-weight:700;',
  b: 'font-weight:700;',
  em: 'font-style:italic;',
  i: 'font-style:italic;',
  u: 'text-decoration:underline;',
  s: 'text-decoration:line-through;',
  a: `color:${ACCENT};text-decoration:underline;`,
  br: '',
  // Le fond et le padding d'un code en ligne sautent chez Outlook : on ne
  // compte que sur la chasse fixe, et surtout le texte n'est jamais perdu.
  code: `font-family:Consolas,'Courier New',monospace;font-size:15px;`,
  pre: `margin:12px 0;padding:12px 14px;background:#f5f5f4;font-family:Consolas,'Courier New',monospace;font-size:14px;line-height:1.5;color:${TEXT};`,
}

// Balises supprimées AVEC leur contenu : les laisser afficherait du code source
// en clair. Rien qui porte du texte rédigé ne doit figurer ici.
const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'link',
  'meta',
  'base',
  'svg',
  'math',
])

const ALIGNS = new Set(['left', 'center', 'right'])

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

// Récupère une déclaration CSS d'un attribut style, en minuscules sans espaces.
function readDeclaration(style: string, prop: string): string | null {
  for (const decl of style.split(';')) {
    const idx = decl.indexOf(':')
    if (idx === -1) continue
    if (decl.slice(0, idx).trim().toLowerCase() !== prop) continue
    return decl
      .slice(idx + 1)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '')
  }
  return null
}

// Largeur utile de la colonne e-mail (coquille 600px moins les marges).
const IMAGE_WIDTH = 560

// Une image d'e-mail exige une URL absolue (le client n'a pas d'origine) et une
// largeur en attribut : Outlook ignore les dimensions en CSS seul.
function emailImageSrc(src: string, origin: string): string | null {
  if (/^https?:\/\//i.test(src)) return src
  if (src.startsWith('/')) return `${origin}${src}`
  return null
}

export async function richTextToEmail(
  html: string,
  origin: string,
): Promise<string> {
  if (!html.trim()) return ''

  // Un seul handler `*` : deux handlers touchant la même balise se marcheraient
  // dessus (le premier peut déjà l'avoir dépliée).
  const rewriter = new HTMLRewriter().on('*', {
    element(el) {
      const tag = el.tagName.toLowerCase()

      if (DROP_WITH_CONTENT.has(tag)) {
        el.remove()
        return
      }

      if (tag === 'img') {
        const src = emailImageSrc(el.getAttribute('src') ?? '', origin)
        const alt = el.getAttribute('alt') ?? ''
        for (const [name] of el.attributes) el.removeAttribute(name)
        if (!src) {
          el.remove()
          return
        }
        el.setAttribute('src', escapeAttr(src))
        el.setAttribute('alt', escapeAttr(alt))
        el.setAttribute('width', String(IMAGE_WIDTH))
        el.setAttribute(
          'style',
          `display:block;width:100%;max-width:${IMAGE_WIDTH}px;height:auto;border:0;border-radius:8px;margin:12px 0;`,
        )
        return
      }

      // Couleur et surlignage : TipTap les pose en <span style> / <mark style>.
      // On ne garde que les valeurs de la palette curée.
      if (tag === 'span' || tag === 'mark') {
        const incomingStyle = el.getAttribute('style') ?? ''
        const prop = tag === 'mark' ? 'background-color' : 'color'
        const value = readDeclaration(incomingStyle, prop)
        const palette = tag === 'mark' ? HIGHLIGHT_COLORS : TEXT_COLORS
        for (const [name] of el.attributes) el.removeAttribute(name)
        if (tag === 'mark') {
          el.tagName = 'span'
          const bg = value && palette.has(value) ? value : '#ffedd5'
          el.setAttribute('style', `background-color:${bg};padding:0 2px;`)
        } else if (value && palette.has(value)) {
          el.setAttribute('style', `color:${value};`)
        } else {
          el.removeAndKeepContent()
        }
        return
      }

      const base = STYLES[tag]
      if (base === undefined) {
        // Balise inconnue (div, section…) : on garde le texte.
        el.removeAndKeepContent()
        return
      }

      // L'alignement vient de TextAlign (attribut style sur le bloc).
      const incoming = el.getAttribute('style') ?? ''
      let style = base
      if (tag === 'p' || tag === 'h2' || tag === 'h3') {
        const align = readDeclaration(incoming, 'text-align')
        if (align && ALIGNS.has(align)) style += `text-align:${align};`
      }

      const href = el.getAttribute('href')
      for (const [name] of el.attributes) el.removeAttribute(name)

      if (tag === 'a') {
        // Un href non http(s) (javascript:, data:) sort du lien : le texte
        // reste, le lien disparaît.
        if (href && /^https?:\/\//i.test(href)) {
          el.setAttribute('href', escapeAttr(href))
          el.setAttribute('target', '_blank')
          el.setAttribute('rel', 'noopener noreferrer')
        } else {
          el.removeAndKeepContent()
          return
        }
      }

      if (style) el.setAttribute('style', style)
    },
  })

  return await rewriter.transform(new Response(html)).text()
}

// L'intro arrive soit en texte brut (crons rappel/digest), soit en HTML riche
// (éditeur admin). Le format est passé par l'appelant, jamais deviné : un texte
// brut contenant « < » serait sinon pris pour du balisage et amputé.
export type IntroFormat = 'text' | 'html'

export async function introToEmail(
  intro: string,
  format: IntroFormat,
  origin: string,
): Promise<string> {
  if (!intro.trim()) return ''
  if (format === 'html') return await richTextToEmail(intro, origin)
  // Texte brut : traitement historique, pour que les campagnes automatiques
  // rendent exactement comme avant.
  const escaped = intro
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
  return escaped.replace(/\r?\n/g, '<br />')
}
