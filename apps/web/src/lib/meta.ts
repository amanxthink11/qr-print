// Per-route <title>, description, canonical URL and language for SEO.
import { useEffect } from 'react'
import { stable } from '@brand'

function setMeta(selector: string, attr: string, value: string, create: () => HTMLElement) {
  let el = document.head.querySelector(selector) as HTMLElement | null
  if (!el) {
    el = create()
    document.head.appendChild(el)
  }
  el.setAttribute(attr, value)
}

export function usePageMeta(meta: { title: string; description: string; path: string; lang: string; noindex?: boolean }) {
  const { title, description, path, lang, noindex } = meta
  useEffect(() => {
    document.title = title
    document.documentElement.lang = lang
    const url = `${stable.portalOrigin}${path}`
    const make = (tag: string, attrs: Record<string, string>) => () => {
      const el = document.createElement(tag)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      return el
    }
    setMeta('meta[name="description"]', 'content', description, make('meta', { name: 'description' }))
    setMeta('link[rel="canonical"]', 'href', url, make('link', { rel: 'canonical' }))
    setMeta('meta[property="og:title"]', 'content', title, make('meta', { property: 'og:title' }))
    setMeta('meta[property="og:description"]', 'content', description, make('meta', { property: 'og:description' }))
    setMeta('meta[property="og:url"]', 'content', url, make('meta', { property: 'og:url' }))
    setMeta('meta[name="robots"]', 'content', noindex ? 'noindex' : 'index,follow', make('meta', { name: 'robots' }))
  }, [title, description, path, lang, noindex])
}
