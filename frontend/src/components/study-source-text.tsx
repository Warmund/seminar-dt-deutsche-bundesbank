type TextBlock = { kind: 'paragraph' | 'bullets' | 'numbered'; lines: string[] }

function textBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = []
  let current: TextBlock | undefined
  for (const line of text.split(/\r\n|\n|\r/)) {
    if (!line.trim()) {
      current = undefined
      continue
    }
    const kind = /^\s*[-*•]\s+\S/.test(line) ? 'bullets'
      : /^\s*\d+[.)]\s+\S/.test(line) ? 'numbered'
      : 'paragraph'
    if (current?.kind === kind) current.lines.push(line)
    else {
      current = { kind, lines: [line] }
      blocks.push(current)
    }
  }
  return blocks
}

function wikidataFields(text: string) {
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.entries(value)
  } catch {
    // Older runs can contain plain text or truncated JSON.
  }
  return []
}

function WikidataFields({ fields }: { fields: [string, unknown][] }) {
  return <dl className="space-y-3">
    {fields.map(([name, value]) => <div key={name}>
      <dt className="font-medium">{name}</dt>
      <dd className="mt-1 border-l pl-3"><WikidataValue value={value} /></dd>
    </div>)}
  </dl>
}

function WikidataValue({ value }: { value: unknown }) {
  if (Array.isArray(value) && value.length) {
    return <ul className="list-disc space-y-1 pl-5">
      {value.map((item, index) => <li key={index}><WikidataValue value={item} /></li>)}
    </ul>
  }
  if (value && typeof value === 'object' && Object.keys(value).length) {
    return <WikidataFields fields={Object.entries(value)} />
  }
  return <span className="whitespace-pre-wrap">{typeof value === 'string' ? value : JSON.stringify(value)}</span>
}

function SourceBody({ source, text }: { source: string; text: string }) {
  const fields = source === 'wikidata' ? wikidataFields(text) : []
  if (fields.length) return <WikidataFields fields={fields} />
  return <div className="space-y-4">
    {textBlocks(text).map(({ kind, lines }, index) => {
      if (kind === 'paragraph') return <p key={index} className="whitespace-pre-wrap">{lines.join('\n')}</p>
      const List = kind === 'numbered' ? 'ol' : 'ul'
      return <List key={index} role="list" className="space-y-1 pl-5">
        {lines.map((line, lineIndex) => <li key={lineIndex} className="whitespace-pre-wrap">{line}</li>)}
      </List>
    })}
  </div>
}

const sourceTitles: Record<string, string> = { website: 'Webinhalte', wikipedia: 'Wikipedia', wikidata: 'Wikidata' }

export type StudyTextBlock = { kind: 'heading' | 'paragraph'; text: string }

type SourceTextProps = { source: string; title?: string } & (
  { text: string; blocks?: never } | { text?: never; blocks: StudyTextBlock[] }
)

export function StudySourceText({ source, title, text, blocks }: SourceTextProps) {
  return <section className="border-b py-5 last:border-0">
    <h3 className="font-semibold">{title ?? (Object.hasOwn(sourceTitles, source) ? sourceTitles[source] : source)}</h3>
    <div className="mt-3 max-w-[72ch] wrap-anywhere text-sm leading-7">
      {blocks ? <div className="space-y-4 whitespace-pre-wrap">
        {blocks.map((block, index) => block.kind === 'heading'
          ? <h4 key={index} className="font-semibold">{block.text}</h4>
          : <p key={index}>{block.text}</p>)}
      </div> : <SourceBody source={source} text={text} />}
    </div>
  </section>
}
