// Source unique de nettoyage HTML du rich text (description events/annonces).
// Le rendu se fait toujours côté client via innerHTML : c'est ici que passe la
// défense XSS. L'allowlist est délibérément petite ; tout attribut non prévu
// est retiré, seul un style couleur/surlignage/alignement de la palette curée
// survit, et les images ne peuvent venir que des fichiers PocketBase.

export const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'H2',
  'H3',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'PRE',
  'CODE',
  'A',
  'IMG',
  'SPAN',
  'MARK',
])

// Palette curée (design system). Seules ces valeurs de couleur/surlignage
// passent le sanitize ; l'éditeur ne propose qu'elles. Source unique, aussi
// consommée par rich-text-editor.ts pour construire les nuanciers.
export const EDITOR_TEXT_COLORS = ['#1c1917', '#57534e', '#ea580c', '#c2410c']
export const EDITOR_HIGHLIGHT_COLORS = [
  '#ffedd5',
  '#f5f5f4',
  '#c9a10a',
  '#ef3340',
]

const TEXT_COLOR_SET = new Set(EDITOR_TEXT_COLORS)
const HIGHLIGHT_SET = new Set(EDITOR_HIGHLIGHT_COLORS)
const ALIGN_SET = new Set(['left', 'center', 'right'])

// Images : uniquement les fichiers servis par PocketBase (upload maison),
// jamais une URL externe, un data: ou un javascript:.
const PB_FILE_SRC = /^(?:https?:\/\/[^/]+)?\/pb\/api\/files\//i

function normalizeColor(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '')
}

// Reconstruit un attribut style à partir des seules déclarations autorisées.
function filterStyle(el: Element): void {
  const raw = el.getAttribute('style') ?? ''
  const kept: string[] = []
  for (const decl of raw.split(';')) {
    const idx = decl.indexOf(':')
    if (idx === -1) continue
    const prop = decl.slice(0, idx).trim().toLowerCase()
    const value = decl.slice(idx + 1).trim()
    if (prop === 'color' && TEXT_COLOR_SET.has(normalizeColor(value))) {
      kept.push(`color: ${normalizeColor(value)}`)
    } else if (
      prop === 'background-color' &&
      HIGHLIGHT_SET.has(normalizeColor(value))
    ) {
      kept.push(`background-color: ${normalizeColor(value)}`)
    } else if (
      prop === 'text-align' &&
      ALIGN_SET.has(value.toLowerCase()) &&
      (el.tagName === 'P' || el.tagName === 'H2' || el.tagName === 'H3')
    ) {
      kept.push(`text-align: ${value.toLowerCase()}`)
    }
  }
  if (kept.length) el.setAttribute('style', kept.join('; '))
  else el.removeAttribute('style')
}

// Retire tous les attributs sauf `keep`, dans l'ordre où on les rencontre.
function stripAttributesExcept(el: Element, keep: Set<string>): void {
  for (const attr of Array.from(el.attributes)) {
    if (!keep.has(attr.name.toLowerCase())) el.removeAttribute(attr.name)
  }
}

export function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

// Extrait pour les cartes de liste : garde seulement l'emphase en ligne
// (gras/italique), aplatit les blocs en texte, retire les images. Sûr à
// injecter dans un <p> clampé, contrairement au HTML riche complet.
const INLINE_EXCERPT_TAGS = new Set(['B', 'STRONG', 'I', 'EM'])
export function inlineExcerpt(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const walk = (node: Element) => {
    for (const el of Array.from(node.children)) {
      walk(el)
      if (el.tagName === 'IMG') {
        el.replaceWith(doc.createTextNode(' '))
        continue
      }
      if (!INLINE_EXCERPT_TAGS.has(el.tagName)) {
        // Espace de fin pour ne pas coller deux blocs voisins.
        el.replaceWith(...Array.from(el.childNodes), doc.createTextNode(' '))
        continue
      }
      for (const attr of Array.from(el.attributes))
        el.removeAttribute(attr.name)
    }
  }
  walk(doc.body)
  return doc.body.innerHTML.replace(/\s+/g, ' ').trim()
}

export function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const walk = (node: Element) => {
    for (const el of Array.from(node.children)) {
      walk(el)
      if (!ALLOWED_TAGS.has(el.tagName)) {
        el.replaceWith(...Array.from(el.childNodes))
        continue
      }
      switch (el.tagName) {
        case 'A': {
          const href = el.getAttribute('href') ?? ''
          stripAttributesExcept(el, new Set())
          if (/^https?:\/\//i.test(href)) {
            el.setAttribute('href', href)
            el.setAttribute('rel', 'noopener nofollow')
            el.setAttribute('target', '_blank')
          }
          break
        }
        case 'IMG': {
          const src = el.getAttribute('src') ?? ''
          const alt = el.getAttribute('alt') ?? ''
          stripAttributesExcept(el, new Set())
          if (PB_FILE_SRC.test(src)) {
            el.setAttribute('src', src)
            if (alt) el.setAttribute('alt', alt)
            el.setAttribute('loading', 'lazy')
          } else {
            // Source non fiable : on retire l'image entière.
            el.remove()
          }
          break
        }
        case 'SPAN':
        case 'MARK':
        case 'P':
        case 'H2':
        case 'H3': {
          stripAttributesExcept(el, new Set(['style']))
          filterStyle(el)
          break
        }
        default:
          stripAttributesExcept(el, new Set())
      }
    }
  }
  walk(doc.body)
  return doc.body.innerHTML
}
