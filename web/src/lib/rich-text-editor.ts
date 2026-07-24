// Cœur unique de l'éditeur de texte riche (description events/annonces).
// Le composant RichTextEditor.astro ne porte que le markup du toolbar ; toute
// la logique (TipTap, popovers, upload image, état actif) vit ici. Une seule
// instance par page : les deux formulaires la partagent via getDescriptionEditor.

import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import TextStyle from '@tiptap/extension-text-style'
import Color from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import { pb, API_BASE } from './pb'
import {
  sanitize,
  EDITOR_TEXT_COLORS,
  EDITOR_HIGHLIGHT_COLORS,
} from './sanitize'
import { pillSegment, pillSegmentActive } from './pill-styles'

export interface DescriptionEditor {
  getHTML(): string
  setHTML(html: string): void
  isEmpty(): boolean
  focus(): void
  destroy(): void
}

export { EDITOR_TEXT_COLORS, EDITOR_HIGHLIGHT_COLORS }

const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp']
// Anti-spam + stockage : plafond d'images par description.
const MAX_IMAGES = 6

let current: DescriptionEditor | null = null

export function getDescriptionEditor(): DescriptionEditor | null {
  return current
}

// Commandes directes (un bouton = une commande, sans popover).
const COMMANDS: Record<string, (e: Editor) => void> = {
  paragraph: (e) => e.chain().focus().setParagraph().run(),
  h2: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  h3: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
  bold: (e) => e.chain().focus().toggleBold().run(),
  italic: (e) => e.chain().focus().toggleItalic().run(),
  bulletList: (e) => e.chain().focus().toggleBulletList().run(),
  orderedList: (e) => e.chain().focus().toggleOrderedList().run(),
  blockquote: (e) => e.chain().focus().toggleBlockquote().run(),
  codeBlock: (e) => e.chain().focus().toggleCodeBlock().run(),
  alignLeft: (e) => e.chain().focus().setTextAlign('left').run(),
  alignCenter: (e) => e.chain().focus().setTextAlign('center').run(),
  alignRight: (e) => e.chain().focus().setTextAlign('right').run(),
  // « Effacer le format » : enlève marques ET remet les blocs en paragraphe.
  // clearNodes règle le bug de l'ancien removeFormat qui laissait les listes.
  clear: (e) => e.chain().focus().unsetAllMarks().clearNodes().run(),
}

// Reflète l'état actif sur les boutons (variante B : fond brand quand actif).
const ACTIVE: Record<string, (e: Editor) => boolean> = {
  bold: (e) => e.isActive('bold'),
  italic: (e) => e.isActive('italic'),
  bulletList: (e) => e.isActive('bulletList'),
  orderedList: (e) => e.isActive('orderedList'),
  blockquote: (e) => e.isActive('blockquote'),
  codeBlock: (e) => e.isActive('codeBlock'),
  alignLeft: (e) => e.isActive({ textAlign: 'left' }),
  alignCenter: (e) => e.isActive({ textAlign: 'center' }),
  alignRight: (e) => e.isActive({ textAlign: 'right' }),
  link: (e) => e.isActive('link'),
}

function blockLabel(e: Editor): string {
  if (e.isActive('heading', { level: 2 })) return 'Titre 2'
  if (e.isActive('heading', { level: 3 })) return 'Titre 3'
  return 'Paragraphe'
}

const IMAGE_MAX_DIM = 1280

// Redimensionne + recompresse en WebP avant l'upload : une photo de téléphone
// (souvent 3-8 Mo, 4000px) devient légère (~100-250 Ko) sans casser la mise en
// page ni le rendu. Les images déjà petites passent telles quelles.
async function compressImage(file: File): Promise<File> {
  if (!IMAGE_MIMES.includes(file.type)) return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file
  }
  const largest = Math.max(bitmap.width, bitmap.height)
  if (largest <= IMAGE_MAX_DIM && file.size <= 900 * 1024) {
    bitmap.close()
    return file
  }
  const scale = Math.min(1, IMAGE_MAX_DIM / largest)
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return file
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  // ponytail: garde-fou 5s sur l'encodage. Si toBlob traîne, on envoie
  // l'original plutôt que de bloquer l'insertion.
  const blob = await Promise.race([
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.8),
    ),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
  ])
  if (!blob) return file
  const name = file.name.replace(/\.[^.]+$/, '') + '.webp'
  return new File([blob], name, { type: 'image/webp' })
}

async function uploadImage(file: File): Promise<string> {
  const form = new FormData()
  form.set('image', file)
  const rec = await pb<{ id: string; image: string }>(
    '/api/collections/editor_images/records',
    { method: 'POST', body: form, auth: true },
  )
  return `${API_BASE}/pb/api/files/editor_images/${rec.id}/${rec.image}`
}

export function mountDescriptionEditor(
  root: HTMLElement,
  opts: { placeholder?: string } = {},
): DescriptionEditor {
  const mount = root.querySelector<HTMLElement>('[data-rte-mount]')
  if (!mount) throw new Error('RichTextEditor: [data-rte-mount] introuvable')

  const editor = new Editor({
    element: mount,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      Link.configure({
        openOnClick: false,
        autolink: false,
        HTMLAttributes: { rel: 'noopener nofollow', target: '_blank' },
        validate: (href) => /^https?:\/\//i.test(href),
      }),
      Image.configure({ inline: false }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Placeholder.configure({
        placeholder:
          opts.placeholder ??
          'Programme, ambiance, public visé, ce qu’il faut apporter…',
      }),
    ],
    editorProps: {
      attributes: {
        class: 'rte-editor rich-text',
        role: 'textbox',
        'aria-multiline': 'true',
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) =>
          f.type.startsWith('image/'),
        )
        if (!files.length) return false
        void handleImageFiles(files)
        return true
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
          f.type.startsWith('image/'),
        )
        if (!files.length) return false
        event.preventDefault()
        void handleImageFiles(files)
        return true
      },
    },
  })

  // ----- popovers (bloc, couleur, lien, caractères) -----
  const panels = Array.from(
    root.querySelectorAll<HTMLElement>('[data-rte-panel]'),
  )
  const closePanels = (except?: HTMLElement) => {
    for (const p of panels) {
      if (p !== except) {
        p.hidden = true
        const trigger = root.querySelector<HTMLElement>(
          `[data-rte-pop="${p.dataset.rtePanel}"]`,
        )
        trigger?.setAttribute('aria-expanded', 'false')
      }
    }
  }
  const openPanel = (name: string) => {
    const panel = panels.find((p) => p.dataset.rtePanel === name)
    if (!panel) return
    const willOpen = panel.hidden
    closePanels(willOpen ? panel : undefined)
    panel.hidden = !willOpen
    const trigger = root.querySelector<HTMLElement>(`[data-rte-pop="${name}"]`)
    trigger?.setAttribute('aria-expanded', String(willOpen))
    if (willOpen && name === 'link') {
      const input = panel.querySelector<HTMLInputElement>('[data-rte-link-url]')
      const active = editor.getAttributes('link').href as string | undefined
      if (input) {
        input.value = active ?? ''
        input.focus()
      }
    }
  }

  for (const trigger of root.querySelectorAll<HTMLElement>('[data-rte-pop]')) {
    trigger.addEventListener('mousedown', (ev) => ev.preventDefault())
    trigger.addEventListener('click', () =>
      openPanel(trigger.dataset.rtePop as string),
    )
  }

  // ----- boutons commande -----
  for (const btn of root.querySelectorAll<HTMLElement>('[data-rte]')) {
    btn.addEventListener('mousedown', (ev) => ev.preventDefault())
    btn.addEventListener('click', () => {
      const cmd = COMMANDS[btn.dataset.rte as string]
      if (cmd) {
        cmd(editor)
        closePanels()
      }
    })
  }

  // ----- couleur / surlignage -----
  for (const sw of root.querySelectorAll<HTMLElement>('[data-rte-color]')) {
    sw.addEventListener('mousedown', (ev) => ev.preventDefault())
    sw.addEventListener('click', () => {
      editor
        .chain()
        .focus()
        .setColor(sw.dataset.rteColor as string)
        .run()
      closePanels()
    })
  }
  for (const sw of root.querySelectorAll<HTMLElement>('[data-rte-highlight]')) {
    sw.addEventListener('mousedown', (ev) => ev.preventDefault())
    sw.addEventListener('click', () => {
      editor
        .chain()
        .focus()
        .setHighlight({ color: sw.dataset.rteHighlight as string })
        .run()
      closePanels()
    })
  }
  root
    .querySelector('[data-rte-color-clear]')
    ?.addEventListener('click', () => {
      editor.chain().focus().unsetColor().run()
      closePanels()
    })
  root
    .querySelector('[data-rte-highlight-clear]')
    ?.addEventListener('click', () => {
      editor.chain().focus().unsetHighlight().run()
      closePanels()
    })

  // ----- caractères spéciaux -----
  for (const ch of root.querySelectorAll<HTMLElement>('[data-rte-char]')) {
    ch.addEventListener('mousedown', (ev) => ev.preventDefault())
    ch.addEventListener('click', () => {
      editor
        .chain()
        .focus()
        .insertContent(ch.dataset.rteChar as string)
        .run()
      closePanels()
    })
  }

  // ----- lien -----
  const linkPanel = panels.find((p) => p.dataset.rtePanel === 'link')
  const linkInput = linkPanel?.querySelector<HTMLInputElement>(
    '[data-rte-link-url]',
  )
  const applyLink = () => {
    const url = linkInput?.value.trim() ?? ''
    if (!/^https?:\/\//i.test(url)) {
      linkInput?.focus()
      return
    }
    if (editor.state.selection.empty) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: url,
          marks: [{ type: 'link', attrs: { href: url } }],
        })
        .run()
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: url })
        .run()
    }
    closePanels()
  }
  linkInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault()
      applyLink()
    }
  })
  linkPanel
    ?.querySelector('[data-rte-link-apply]')
    ?.addEventListener('click', applyLink)
  linkPanel
    ?.querySelector('[data-rte-link-remove]')
    ?.addEventListener('click', () => {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      closePanels()
    })

  // ----- image (upload PocketBase) -----
  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.accept = IMAGE_MIMES.join(',')
  fileInput.hidden = true
  root.appendChild(fileInput)
  const errorEl = root.querySelector<HTMLElement>('[data-rte-error]')
  const statusEl = root.querySelector<HTMLElement>('[data-rte-status]')
  const imageBtn = root.querySelector<HTMLButtonElement>('[data-rte-image]')
  const showError = (msg: string) => {
    if (errorEl) {
      errorEl.textContent = msg
      errorEl.hidden = false
    }
  }
  const clearError = () => {
    if (errorEl) errorEl.hidden = true
  }
  const setUploading = (on: boolean) => {
    if (statusEl) statusEl.hidden = !on
    if (imageBtn) imageBtn.disabled = on
  }

  const imageCount = (): number => {
    let n = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'image') n++
      return true
    })
    return n
  }

  let uploading = false
  // Pipeline image unique : bouton, coller, glisser-déposer y passent tous.
  async function handleImageFiles(files: FileList | File[] | null) {
    clearError()
    const file = files && files[0]
    if (!file || uploading) return
    if (!IMAGE_MIMES.includes(file.type)) {
      showError('Image JPEG, PNG ou WebP uniquement.')
      return
    }
    if (file.size > IMAGE_MAX_BYTES) {
      showError('Image trop lourde (5 Mo maximum).')
      return
    }
    if (imageCount() >= MAX_IMAGES) {
      showError(`Maximum ${MAX_IMAGES} images par description.`)
      return
    }
    uploading = true
    setUploading(true)
    try {
      const compressed = await compressImage(file)
      const src = await uploadImage(compressed)
      // Un paragraphe suit l'image : sinon le nœud reste sélectionné et la
      // frappe l'écrase. Le curseur atterrit sous l'image.
      editor
        .chain()
        .focus()
        .insertContent([
          { type: 'image', attrs: { src } },
          { type: 'paragraph' },
        ])
        .run()
    } catch {
      showError("Échec de l'envoi de l'image, réessaie.")
    } finally {
      uploading = false
      setUploading(false)
    }
  }
  root.querySelector('[data-rte-image]')?.addEventListener('click', () => {
    clearError()
    fileInput.click()
  })
  fileInput.addEventListener('change', () => {
    const files = fileInput.files
    fileInput.value = ''
    void handleImageFiles(files)
  })

  // ----- état actif + label bloc -----
  const activeButtons = Array.from(
    root.querySelectorAll<HTMLElement>('[data-rte]'),
  ).filter((b) => b.dataset.rte && ACTIVE[b.dataset.rte])
  const linkTrigger = root.querySelector<HTMLElement>('[data-rte-pop="link"]')
  const blockLabelEl = root.querySelector<HTMLElement>('[data-rte-block-label]')
  const syncState = () => {
    for (const b of activeButtons) {
      const on = ACTIVE[b.dataset.rte as string](editor)
      b.classList.toggle('is-active', on)
      b.setAttribute('aria-pressed', String(on))
    }
    if (linkTrigger) {
      const on = editor.isActive('link')
      linkTrigger.classList.toggle('is-active', on)
      linkTrigger.setAttribute('aria-pressed', String(on))
    }
    if (blockLabelEl) blockLabelEl.textContent = blockLabel(editor)
  }
  editor.on('selectionUpdate', syncState)
  editor.on('transaction', syncState)

  // ----- fermeture popovers (clic extérieur / Échap) -----
  const onDocClick = (ev: MouseEvent) => {
    if (!root.contains(ev.target as Node)) closePanels()
  }
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') closePanels()
  }
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKey)

  // ----- toggle Éditer / Aperçu -----
  const editWrap = root.querySelector<HTMLElement>('[data-rte-editwrap]')
  const preview = root.querySelector<HTMLElement>('[data-rte-preview]')
  const segEdit = root.querySelector<HTMLElement>('[data-rte-view="edit"]')
  const segPreview = root.querySelector<HTMLElement>(
    '[data-rte-view="preview"]',
  )
  const setView = (mode: 'edit' | 'preview') => {
    const previewing = mode === 'preview'
    if (previewing && preview) preview.innerHTML = sanitize(editor.getHTML())
    if (editWrap) editWrap.hidden = previewing
    if (preview) preview.hidden = !previewing
    if (segEdit)
      segEdit.className = previewing ? pillSegment() : pillSegmentActive()
    if (segPreview)
      segPreview.className = previewing ? pillSegmentActive() : pillSegment()
    closePanels()
  }
  segEdit?.addEventListener('click', () => setView('edit'))
  segPreview?.addEventListener('click', () => setView('preview'))

  const api: DescriptionEditor = {
    getHTML: () => editor.getHTML(),
    setHTML: (html) => editor.commands.setContent(html, false),
    isEmpty: () => editor.isEmpty,
    focus: () => editor.commands.focus(),
    destroy: () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
      editor.destroy()
      current = null
    },
  }
  current = api
  syncState()
  return api
}
