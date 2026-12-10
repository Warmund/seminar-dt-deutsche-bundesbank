import type { ReactNode } from 'react'

// Minimal, safe Markdown rendering for model output: paragraphs, headings, lists, **bold**, *italic* and `code`.
// No HTML is interpreted; everything else stays plain text.

function inline(text: string, key: string): ReactNode[] {
  const parts: ReactNode[] = []
  const pattern = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_)/g
  let last = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const id = `${key}-${index++}`
    if (match[2] ?? match[3]) parts.push(<strong key={id}>{match[2] ?? match[3]}</strong>)
    else if (match[4]) parts.push(<code key={id} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{match[4]}</code>)
    else parts.push(<em key={id}>{match[5] ?? match[6]}</em>)
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flushParagraph = () => {
    if (paragraph.length) blocks.push(<p key={`p${blocks.length}`}>{inline(paragraph.join(' '), `p${blocks.length}`)}</p>)
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    const items = list.items.map((item, index) => <li key={index}>{inline(item, `l${blocks.length}-${index}`)}</li>)
    blocks.push(list.ordered ? <ol key={`l${blocks.length}`} className="list-decimal pl-5">{items}</ol> : <ul key={`l${blocks.length}`} className="list-disc pl-5">{items}</ul>)
    list = null
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      flushParagraph()
      const ordered = !!numbered
      if (list && list.ordered !== ordered) flushList()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
    } else if (heading) {
      flushParagraph()
      flushList()
      blocks.push(<p key={`h${blocks.length}`} className="font-semibold">{inline(heading[1], `h${blocks.length}`)}</p>)
    } else if (!line.trim()) {
      flushParagraph()
      flushList()
    } else {
      flushList()
      paragraph.push(line.trim())
    }
  }
  flushParagraph()
  flushList()
  return <div className={`flex flex-col gap-2 ${className ?? ''}`}>{blocks}</div>
}
