import DOMPurify from 'dompurify'

// Everything Markdown produces, plus the plain HTML people mix into it. No styles, forms, media or scripts.
const ALLOWED_TAGS = [
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'input'],
  ...['a', 'img', 'strong', 'b', 'em', 'i', 'del', 's', 'u', 'ins', 'mark', 'sub', 'sup', 'kbd', 'samp', 'var', 'small'],
  ...['table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'details', 'summary', 'dl', 'dt', 'dd', 'div', 'span']
]
const ALLOWED_ATTR = ['href', 'src', 'alt', 'title', 'align', 'start', 'type', 'checked', 'colspan', 'rowspan', 'open']

/** Turns HTML made from a note into safe content for the preview. */
export function toSafeNodes(unsafeHtml: string): Node[] {
  const html = DOMPurify.sanitize(unsafeHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false
  })
  // This document is not on screen, so nothing in it loads while it is being changed.
  const { body } = new DOMParser().parseFromString(html, 'text/html')

  // The app window loads nothing from the web, so a picture becomes a link to it.
  for (const image of body.querySelectorAll('img')) {
    const label = image.alt || image.getAttribute('src') || ''
    if (image.closest('a')) {
      image.replaceWith(label)
      continue
    }
    const link = document.createElement('a')
    link.href = image.getAttribute('src') ?? ''
    link.textContent = label
    image.replaceWith(link)
  }
  for (const link of body.querySelectorAll('a[href]')) link.setAttribute('title', link.getAttribute('href')!)
  for (const input of body.querySelectorAll('input')) {
    if (input.type === 'checkbox') input.disabled = true
    else input.remove()
  }
  for (const pre of body.querySelectorAll('pre')) {
    const block = document.createElement('div')
    block.className = 'code-block'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.textContent = 'Copy'
    pre.replaceWith(block)
    block.append(pre, copy)
  }
  return [...body.childNodes]
}
