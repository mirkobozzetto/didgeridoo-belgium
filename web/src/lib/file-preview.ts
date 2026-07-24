// Prévisualisation + retrait des fichiers image d'un <input type=file>, partagé
// par l'Affiche (single) et les Photos (multiple). Reconstruit input.files via
// DataTransfer pour permettre le retrait individuel. Design system : vignette
// rounded-lg + ring stone, bouton X neutre stone -> brand au survol.

interface FilePreviewOptions {
  max?: number
}

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'

export function initFilePreview(
  input: HTMLInputElement,
  container: HTMLElement,
  opts: FilePreviewOptions = {},
): void {
  const urls: string[] = []

  const revoke = () => {
    for (const url of urls) URL.revokeObjectURL(url)
    urls.length = 0
  }

  const setFiles = (files: File[]) => {
    const dt = new DataTransfer()
    for (const file of files) dt.items.add(file)
    input.files = dt.files
  }

  const render = () => {
    revoke()
    container.replaceChildren()
    const files = Array.from(input.files ?? [])
    container.hidden = files.length === 0

    files.forEach((file, index) => {
      const url = URL.createObjectURL(file)
      urls.push(url)

      const cell = document.createElement('div')
      cell.className =
        'relative h-20 w-20 overflow-hidden rounded-lg ring-1 ring-stone-900/10'

      const img = document.createElement('img')
      img.src = url
      img.alt = file.name
      img.className = 'h-full w-full object-cover'

      const remove = document.createElement('button')
      remove.type = 'button'
      remove.setAttribute('aria-label', 'Retirer ce fichier')
      remove.className =
        'absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-stone-500 shadow-card ring-1 ring-stone-900/10 transition hover:text-brand-700'
      remove.innerHTML = CLOSE_ICON
      remove.addEventListener('click', () => {
        setFiles(files.filter((_, i) => i !== index))
        render()
      })

      cell.append(img, remove)
      container.appendChild(cell)
    })
  }

  input.addEventListener('change', () => {
    if (opts.max) {
      const files = Array.from(input.files ?? [])
      if (files.length > opts.max) setFiles(files.slice(0, opts.max))
    }
    render()
  })
}
