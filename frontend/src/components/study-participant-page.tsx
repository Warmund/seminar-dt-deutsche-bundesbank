import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Bot, Check, Layers2, LoaderCircle, SendHorizontal } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ZoomableImage } from '@/components/zoomable-image'
import { StudySourceText, type StudyTextBlock } from '@/components/study-source-text'
import { Markdown } from '@/components/markdown'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { INTRO, SECTION_CODES, TEXT, TLX, USEFUL_SOURCES, sectionName, type IntroVariant, type Language, type TlxScale, type UsefulSource } from '@/lib/study-i18n'
import { osmRows } from '@/lib/study-osm'
import { questionnaireBlocks, questionnaireLabels, type QuestionnaireDraft } from '@/lib/study-questionnaire'

type Status = 'created' | 'running' | 'questionnaire' | 'completed'
type Me = { participant_code: string; language: Language; status: Status; intro: IntroVariant; cases: { rank: number; name: string; decided: boolean }[]; total: number; questionnaire_draft?: QuestionnaireDraft }
type ChatMessage = { question: string; answer: string; fallback?: 'quota' | 'rate_limit' | null }
type CaseData = {
  rank: number; total: number; name: string; sources: Record<string, StudyTextBlock[]>; tags: Record<string, unknown>
  images: Record<'satellite' | 'osm', boolean>; clues: Record<string, string>
  ai: { code: string | null; confidence: number | null; explanation: string; evidence: string[]; uncertainty: string }
  entry: { decision: string | null; final_code: string | null; certainty: number | null; useful_sources: UsefulSource[] | null; rationale: string; messages: ChatMessage[] }
}

class StudyError extends Error {
  status: number
  constructor(code: string, status: number) { super(code); this.status = status }
}

async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/study/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const value = await response.json().catch(() => null)
  if (!response.ok) throw new StudyError(typeof value?.detail === 'string' ? value.detail : 'generic', response.status)
  return value as T
}

// Timing events are best effort; the server measures the time between them.
function sendEvent(action: 'show' | 'hide', rank?: number) {
  void fetch('/api/study/me/events', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rank ? { action, rank } : { action }) }).catch(() => undefined)
}

function Shell({ language, children, side }: { language: Language; children: React.ReactNode; side?: React.ReactNode }) {
  return <div className="min-h-svh bg-muted/40 font-sans text-foreground">
    <header className="flex h-14 items-center justify-between border-b bg-background px-4 lg:px-8">
      <div className="flex items-center gap-2 text-sm font-medium"><span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Layers2 aria-hidden="true" className="size-4" /></span>{TEXT[language].appName}</div>
      {side}
    </header>
    <main className="mx-auto w-full max-w-[1600px] p-4 lg:p-8">{children}</main>
  </div>
}

export function StudyParticipantPage() {
  const [me, setMe] = useState<Me | null>(null)
  const [language, setLanguage] = useState<Language>(() => navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'en')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const t = TEXT[language]
  const message = useCallback((e: unknown) => {
    const code = e instanceof StudyError ? e.message : 'generic'
    return TEXT[language].errors[code] ?? TEXT[language].errors.generic
  }, [language])

  const refresh = useCallback(async () => {
    try {
      const value = await call<Me>('me')
      setMe(value)
      setLanguage(value.language)
      setError('')
    } catch (e) {
      setMe(null)
      if (!(e instanceof StudyError && e.status === 401)) setError(message(e))
    } finally { setLoading(false) }
  }, [message])

  useEffect(() => { void refresh() }, [refresh])

  if (loading) return <main className="flex min-h-svh items-center justify-center" role="status"><LoaderCircle aria-hidden="true" className="size-8 animate-spin text-muted-foreground" /><span className="sr-only">{t.loading}</span></main>
  if (!me) return <CodeForm language={language} initialError={error} onDone={refresh} message={message} />
  const side = <Badge variant="outline">{t.participant}: {me.participant_code}</Badge>
  if (me.status === 'created') return <Shell language={language} side={side}><Intro language={language} variant={me.intro} participantCode={me.participant_code} total={me.total} onStart={async () => { await call('me/start', 'POST', { consent: true }); await refresh() }} message={message} /></Shell>
  if (me.status === 'running') return <Shell language={language} side={side}><Cases me={me} language={language} onChanged={refresh} message={message} /></Shell>
  if (me.status === 'questionnaire') return <Shell language={language} side={side}><QuestionnaireForm initial={me.questionnaire_draft} language={language} onDone={refresh} message={message} /></Shell>
  return <Shell language={language} side={side}><Card className="mx-auto mt-12 max-w-xl"><CardHeader><CardTitle role="heading" aria-level={1}>{t.doneTitle}</CardTitle><CardDescription>{t.doneText}</CardDescription></CardHeader></Card></Shell>
}

function CodeForm({ language, initialError, onDone, message }: { language: Language; initialError: string; onDone: () => Promise<void>; message: (e: unknown) => string }) {
  const [code, setCode] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('code') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)
  const t = TEXT[language]
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await call('access', 'POST', { code }); await onDone() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  return <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-12 font-sans text-foreground">
    <div className="flex w-full max-w-sm flex-col gap-6">
      <div className="flex items-center justify-center gap-2 text-sm font-medium"><span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Layers2 aria-hidden="true" className="size-4" /></span>{t.appName}</div>
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={1}>{t.codeTitle}</CardTitle><CardDescription>{t.codeDescription}</CardDescription></CardHeader>
        <CardContent><form onSubmit={submit}><FieldGroup>
          <Field><FieldLabel htmlFor="study-code">{t.codeLabel}</FieldLabel><Input id="study-code" value={code} onChange={e => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" maxLength={40} required className="font-mono tracking-widest" /></Field>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <Button type="submit" disabled={busy || !code.trim()}>{t.codeSubmit}<ArrowRight data-icon="inline-end" aria-hidden="true" /></Button>
        </FieldGroup></form></CardContent>
      </Card>
    </div>
  </div>
}

function Intro({ language, variant, participantCode, total, onStart, message }: {
  language: Language; variant: IntroVariant; participantCode: string; total: number; onStart: () => Promise<void>; message: (e: unknown) => string
}) {
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const intro = INTRO[language](variant, total)

  async function start() {
    if (!consent || busy) return
    setBusy(true)
    setError('')
    try { await onStart() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }

  return <Card className="mx-auto mt-8 max-w-3xl">
    <CardHeader><CardTitle role="heading" aria-level={1} className="text-xl">{intro.title}</CardTitle><CardDescription>{TEXT[language].participant}: {participantCode}</CardDescription></CardHeader>
    <CardContent className="flex flex-col gap-5 text-sm leading-relaxed">
      <section><h2 className="mb-1 font-semibold">{intro.purposeHeading}</h2><Markdown text={`${intro.purpose}\n\n${intro.term}`} /></section>
      <section>
        <h2 className="mb-1 font-semibold">{intro.viewHeading}</h2>
        <Markdown text={intro.view.map(text => `- ${text}`).join('\n')} />
      </section>
      <section>
        <h2 className="mb-1 font-semibold">{intro.flowHeading}</h2>
        <ol className="list-decimal space-y-1 pl-5">{intro.flow.map(text => <li key={text}>{text}</li>)}</ol>
        <p className="mt-2">{intro.duration}</p>
      </section>
      <section>
        <h2 className="mb-1 font-semibold">{intro.guideHeading}</h2>
        <ul className="list-disc space-y-1 pl-5">{intro.guide.map(text => <li key={text}>{text}</li>)}</ul>
      </section>
      <section><h2 className="mb-1 font-semibold">{intro.privacyHeading}</h2><p>{intro.privacy}</p></section>
      <section><h2 className="mb-1 font-semibold">{intro.voluntaryHeading}</h2><p>{intro.voluntary}</p></section>
      <Field orientation="horizontal">
        <Checkbox id="study-consent" checked={consent} disabled={busy} onCheckedChange={value => setConsent(value === true)} />
        <FieldLabel htmlFor="study-consent">{intro.consent}</FieldLabel>
      </Field>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button className="self-start" size="lg" disabled={!consent || busy} onClick={start}>{TEXT[language].start}<ArrowRight data-icon="inline-end" aria-hidden="true" /></Button>
    </CardContent>
  </Card>
}

function ScaleButtons({ value, onChange, values, label, low, high, compact = false }: { value: number | null; onChange: (value: number) => void; values: number[]; label: string; low: string; high: string; compact?: boolean }) {
  return <div className="flex flex-col gap-1">
    <div role="radiogroup" aria-label={label} className={compact ? 'grid gap-0.5' : 'flex gap-2'} style={compact ? { gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` } : undefined}>
      {values.map(option => <Button key={option} type="button" role="radio" aria-checked={value === option} aria-label={`${option}`} variant={value === option ? 'default' : 'outline'} className={compact ? 'h-8 min-w-0 px-0 text-[0.65rem]' : 'flex-1'} onClick={() => onChange(option)}>{compact ? (option === value || option % 50 === 0 ? option : '') : option}</Button>)}
    </div>
    <p className="flex justify-between text-xs text-muted-foreground"><span>{low}</span><span>{high}</span></p>
  </div>
}

function Cases({ me, language, onChanged, message }: { me: Me; language: Language; onChanged: () => Promise<void>; message: (e: unknown) => string }) {
  const t = TEXT[language]
  const missing = me.cases.filter(item => !item.decided)
  const open = missing.length
  const [selected, setRank] = useState(1)
  const rank = missing.find(item => item.rank >= selected)?.rank ?? missing[0]?.rank
  const [data, setData] = useState<CaseData | null>(null)
  const [mode, setMode] = useState<'' | 'confirm' | 'correct'>('')
  const [code, setCode] = useState('')
  const [certainty, setCertainty] = useState<number | null>(null)
  const [useful, setUseful] = useState<UsefulSource[]>([])
  const [rationale, setRationale] = useState('')
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState<{ rank: number; question: string } | null>(null)
  const chatHistory = useRef<HTMLDivElement>(null)
  const pendingQuestion = sending && sending.rank === rank ? sending.question : null
  const messageCount = data?.entry.messages.length ?? 0
  useEffect(() => {
    const history = chatHistory.current
    if (history) history.scrollTop = history.scrollHeight
  }, [rank, pendingQuestion, messageCount])
  const [error, setError] = useState('')
  const [pending, setPending] = useState<number | null>(null)
  const rankRef = useRef(rank)

  const reset = useCallback((value: CaseData) => {
    const final = value.entry.final_code
    setMode(final ? (final === value.ai.code ? 'confirm' : 'correct') : '')
    setCode(final && final !== value.ai.code ? final : '')
    setCertainty(value.entry.certainty)
    setUseful(value.entry.useful_sources ?? [])
    setRationale(value.entry.rationale)
  }, [])

  useEffect(() => {
    let active = true
    rankRef.current = rank
    if (!rank) return
    sendEvent('show', rank)
    setData(null)
    setError('')
    setQuestion('')
    call<CaseData>(`me/cases/${rank}`).then(value => {
      if (active) { setData(value); reset(value) }
    }).catch(e => {
      if (!active) return
      if (e instanceof StudyError && e.message === 'case_decided') void onChanged()
      else setError(message(e))
    })
    return () => { active = false }
  }, [rank, reset, message, onChanged])

  useEffect(() => {
    if (!rank) return
    const visibility = () => sendEvent(document.visibilityState === 'hidden' ? 'hide' : 'show', document.visibilityState === 'hidden' ? undefined : rankRef.current)
    const leave = () => sendEvent('hide')
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', leave)
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', leave) }
  }, [rank])

  const finalCode = mode === 'confirm' ? data?.ai.code ?? '' : mode === 'correct' ? code : ''
  const saved = data?.entry
  const savedMode = saved?.final_code ? (saved.final_code === data?.ai.code ? 'confirm' : 'correct') : ''
  const dirty = !!data && (mode !== savedMode || finalCode !== (saved?.final_code ?? '') || certainty !== saved?.certainty || useful.join() !== (saved?.useful_sources ?? []).join() || rationale.trim() !== (saved?.rationale ?? ''))
  const complete = !!finalCode && !!certainty && useful.length > 0 && !!rationale.trim()
  // "None of these" excludes every other answer.
  function toggleSource(source: UsefulSource) {
    setUseful(current => current.includes(source) ? current.filter(item => item !== source)
      : source === 'none' ? ['none']
        : USEFUL_SOURCES.filter(item => item !== 'none' && (item === source || current.includes(item))))
  }
  function go(target: number) {
    if (dirty) setPending(target)
    else setRank(target)
  }

  async function save() {
    if (!data || !complete) return
    setBusy(true)
    setError('')
    try {
      await call(`me/cases/${rank}/decision`, 'POST', { final_code: finalCode, certainty, useful_sources: useful, rationale: rationale.trim() })
      setData(null)
      await onChanged()
    } catch (e) {
      if (e instanceof StudyError && e.message === 'case_decided') await onChanged()
      else setError(message(e))
    } finally { setBusy(false) }
  }

  async function ask() {
    const text = question.trim()
    if (!data || sending || !text) return
    setSending({ rank, question: text })
    setQuestion('')
    setError('')
    try {
      const answer = await call<ChatMessage>(`me/cases/${rank}/chat`, 'POST', { question: text })
      setData(current => {
        if (current?.rank !== rank || current.entry.messages.slice(messageCount).some(item => item.question === answer.question && item.answer === answer.answer)) return current
        return { ...current, entry: { ...current.entry, messages: [...current.entry.messages, answer] } }
      })
    } catch (e) {
      if (rankRef.current === rank) {
        setQuestion(current => current || text)
        setError(message(e))
      }
    } finally { setSending(null) }
  }

  async function finish() {
    if (open > 0) return
    setBusy(true)
    setError('')
    try { await call('me/finish-cases', 'POST'); await onChanged() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }

  const total = me.cases.length
  if (!open) return <Card className="mx-auto max-w-xl">
    <CardHeader><CardTitle role="heading" aria-level={1}>{t.finishHint(0)}</CardTitle>
      <CardDescription>{t.finishProgress(total, total)} {t.finishText}</CardDescription>
    </CardHeader>
    <CardContent>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button disabled={busy} onClick={finish}>{t.finish}<ArrowRight data-icon="inline-end" /></Button>
    </CardContent>
  </Card>
  const locations = osmRows(data?.tags ?? {}, language)
  return <div className="flex flex-col gap-5">
    <div className="flex flex-col gap-3 rounded-xl border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{t.caseOf(rank, total)}</p>
        <h1 className="truncate text-lg font-semibold tracking-tight">{data?.name ?? me.cases.find(item => item.rank === rank)?.name}</h1>
      </div>
    </div>
    <nav aria-label={t.cases} className="flex flex-wrap items-center gap-2">
      {me.cases.map(item => <Button key={item.rank} disabled={busy || item.decided} size="sm" variant={item.rank === rank ? 'default' : 'outline'} aria-current={item.rank === rank ? 'step' : undefined} onClick={() => item.rank !== rank && go(item.rank)} className="min-w-10">
        {item.decided && <Check data-icon="inline-start" aria-label={t.decided} />}{item.rank}
      </Button>)}
      <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">{t.finishHint(open)}<Progress className="w-24" value={total ? ((total - open) / total) * 100 : 0} aria-label={t.decided} /></span>
    </nav>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {!data ? <div className="flex justify-center py-16" role="status"><LoaderCircle aria-hidden="true" className="size-6 animate-spin text-muted-foreground" /><span className="sr-only">{t.loading}</span></div> :
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,1fr)]">
        <Card className="min-w-0 gap-4 shadow-none xl:sticky xl:top-4">
          <CardHeader><CardTitle>{t.sources}</CardTitle></CardHeader>
          <CardContent>
            <Tabs defaultValue="texts" key={rank}>
              <TabsList className="h-auto! min-h-8 w-full flex-wrap">
                <TabsTrigger value="texts">{t.website}</TabsTrigger>
                <TabsTrigger value="images">{t.images}</TabsTrigger>
                <TabsTrigger value="tags">{t.tags}</TabsTrigger>
                {Object.keys(data.clues).length > 0 && <TabsTrigger value="clues">{t.clues}</TabsTrigger>}
              </TabsList>
              <TabsContent value="texts" className="max-h-[65vh] overflow-y-auto pr-2">
                {Object.entries(data.sources).map(([source, blocks]) => <StudySourceText key={source} source={source} title={source === 'website' ? t.website : undefined} blocks={blocks} />)}
                {!Object.keys(data.sources).length && <p className="py-4 text-sm text-muted-foreground">{t.noTexts}</p>}
              </TabsContent>
              <TabsContent value="images">
                {(['satellite', 'osm'] as const).map(kind => <section key={kind} className="mt-4"><h3 className="font-medium">{kind === 'satellite' ? t.satellite : t.map}</h3>
                  {data.images[kind] ? <ZoomableImage key={`${rank}/${kind}`} src={`/api/study/me/cases/${rank}/images/${kind}`} label={kind === 'satellite' ? t.satellite : t.map} language={language} fitToScreen /> : <p className="py-2 text-sm text-muted-foreground">{t.missing}</p>}
                </section>)}
              </TabsContent>
              <TabsContent value="tags" className="max-h-[65vh] overflow-y-auto">
                <p className="py-3 text-sm text-muted-foreground">{t.tagsDescription}</p>
                {locations.length ? <Table><TableBody>
                  {locations.map(([label, value], index) => <TableRow key={index}>
                    <TableCell className="whitespace-normal font-medium">{label}</TableCell>
                    <TableCell className="whitespace-normal wrap-anywhere">{value}</TableCell>
                  </TableRow>)}
                </TableBody></Table> : <p className="py-4 text-sm text-muted-foreground">{t.noTags}</p>}
              </TabsContent>
              <TabsContent value="clues" className="max-h-[65vh] overflow-y-auto pr-2">
                {Object.entries(data.clues).map(([source, text]) => <section className="mt-4" key={source}><h3 className="font-medium">{source}</h3><Markdown className="text-sm" text={text} /></section>)}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card className="shadow-none">
            <CardHeader className="gap-3">
              <CardTitle>{t.suggestion}</CardTitle>
              <div className="flex items-center gap-3 rounded-lg border border-primary/20 bg-primary/10 px-3 py-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">{data.ai.code ?? '–'}</span>
                <div className="min-w-0">
                  <p className="font-semibold leading-snug text-primary">{sectionName(data.ai.code, language) || t.noSuggestion}</p>
                  <p className="text-xs text-muted-foreground">{t.confidence}: {data.ai.confidence !== null ? `${(data.ai.confidence * 100).toLocaleString(language === 'de' ? 'de-DE' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %` : t.noConfidence}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <h3 className="border-t pt-3 font-semibold">{t.explanation}</h3>
              <Markdown className="text-sm leading-relaxed" text={data.ai.explanation || t.noExplanation} />
              {data.ai.evidence.map((text, index) => <Markdown className="text-sm text-muted-foreground" key={index} text={text} />)}
              {data.ai.uncertainty && <Markdown className="text-sm" text={`**${t.uncertainty}:** ${data.ai.uncertainty}`} />}
            </CardContent>
          </Card>
          <Card className="gap-0 overflow-hidden border-violet-200 py-0 shadow-none dark:border-violet-900">
            <div className="flex items-center gap-3 border-b border-violet-200 bg-violet-50 px-5 py-3 dark:border-violet-900 dark:bg-violet-950/40">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white"><Bot aria-hidden="true" className="size-4" /></span>
              <div><h2 className="text-sm font-semibold">{t.questions}</h2><p className="text-xs text-muted-foreground">{t.questionsHint}</p></div>
            </div>
            <div ref={chatHistory} className="flex max-h-[28rem] min-h-28 flex-col gap-3 overflow-y-auto bg-violet-50/30 px-4 py-4 dark:bg-transparent" aria-live="polite">
              {!messageCount && !pendingQuestion && <p className="m-auto max-w-xs text-center text-xs text-muted-foreground">{t.chatEmpty}</p>}
              {data.entry.messages.map((item, index) => <div key={index} className="flex flex-col gap-3">
                <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">{item.question}</div>
                <div className="flex max-w-[92%] gap-2"><span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white"><Bot aria-hidden="true" className="size-3.5" /></span>
                  <div className="rounded-2xl rounded-tl-sm border bg-background px-3.5 py-2">
                    <Markdown className="text-sm" text={item.answer} />
                  </div></div>
              </div>)}
              {pendingQuestion && <>
                <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">{pendingQuestion}</div>
                <div className="flex gap-2"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white"><Bot aria-hidden="true" className="size-3.5" /></span><div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border bg-background px-3.5 py-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />{t.asking}</div></div>
              </>}
            </div>
            <form className="flex items-end gap-2 border-t bg-background p-3" onSubmit={event => { event.preventDefault(); void ask() }}>
              <Textarea id="study-question" aria-label={t.question} rows={1} className="max-h-32 min-h-10 resize-none" placeholder={t.chatPlaceholder} value={question} maxLength={2000} onChange={e => setQuestion(e.target.value)}
                onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask() } }} />
              <Button type="submit" size="icon" className="shrink-0 bg-violet-600 text-white hover:bg-violet-700" disabled={!!sending || !question.trim()} aria-label={t.ask}><SendHorizontal aria-hidden="true" /></Button>
            </form>
          </Card>
          <Card className="border-primary/25 shadow-none">
            <CardHeader><CardTitle className="flex items-center justify-between gap-3">{t.yourDecision}{dirty ? <Badge variant="outline">{t.unsaved}</Badge> : saved?.final_code ? <Badge variant="secondary"><Check data-icon="inline-start" />{t.saved}</Badge> : null}</CardTitle></CardHeader>
            <CardContent><FieldGroup>
              <div role="radiogroup" aria-label={t.yourDecision} className="grid gap-2 sm:grid-cols-2">
                <Button type="button" role="radio" aria-checked={mode === 'confirm'} variant={mode === 'confirm' ? 'default' : 'outline'} disabled={!data.ai.code || !SECTION_CODES.includes(data.ai.code)} onClick={() => setMode('confirm')}>{t.confirm}{data.ai.code ? ` (${data.ai.code})` : ''}</Button>
                <Button type="button" role="radio" aria-checked={mode === 'correct'} variant={mode === 'correct' ? 'default' : 'outline'} onClick={() => setMode('correct')}>{t.correct}</Button>
              </div>
              {mode === 'correct' && <Field><FieldLabel>{t.classLabel}</FieldLabel><Select value={code} onValueChange={setCode}><SelectTrigger aria-label={t.classLabel}><SelectValue placeholder={t.chooseClass} /></SelectTrigger><SelectContent><SelectGroup>{SECTION_CODES.filter(item => item !== data.ai.code).map(item => <SelectItem key={item} value={item}>{item} · {sectionName(item, language)}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>}
              <Field><FieldLabel>{t.certainty}</FieldLabel><ScaleButtons value={certainty} onChange={setCertainty} values={[1, 2, 3, 4, 5]} label={t.certainty} low={t.certaintyLow} high={t.certaintyHigh} /></Field>
              <FieldSet>
                <FieldLegend variant="label">{t.usefulQuestion}</FieldLegend>
                <FieldDescription>{t.usefulHint}</FieldDescription>
                <FieldGroup data-slot="checkbox-group" className="gap-3">{USEFUL_SOURCES.map(source => <Field key={source} orientation="horizontal">
                  <Checkbox id={`useful-${source}`} checked={useful.includes(source)} onCheckedChange={() => toggleSource(source)} />
                  <FieldLabel htmlFor={`useful-${source}`} className="font-normal">{t.usefulSources[source]}</FieldLabel>
                </Field>)}</FieldGroup>
              </FieldSet>
              <Field><FieldLabel htmlFor="study-rationale">{t.rationale}</FieldLabel><Textarea id="study-rationale" className="min-h-24" placeholder={t.rationaleHint} value={rationale} maxLength={5000} onChange={e => setRationale(e.target.value)} /></Field>
              <p className="text-sm text-muted-foreground">{t.saveHint}</p>
              <Button disabled={busy || !!sending || !complete || !dirty} onClick={save}>{t.save}</Button>
            </FieldGroup></CardContent>
          </Card>
        </div>
      </div>}
    <Dialog open={pending !== null} onOpenChange={value => { if (!value) setPending(null) }}>
      <DialogContent showCloseButton={false}>
        <DialogHeader><DialogTitle>{t.discardTitle}</DialogTitle><DialogDescription>{t.discardText}</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={() => setPending(null)}>{t.stay}</Button><Button variant="destructive" onClick={() => { const target = pending; setPending(null); if (data) reset(data); if (target !== null) setRank(target) }}>{t.discard}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}

const tlxSteps = Array.from({ length: 21 }, (_, index) => index * 5)
const ratingSteps = [1, 2, 3, 4, 5]

function QuestionnaireForm({ initial, language, onDone, message }: {
  initial?: QuestionnaireDraft; language: Language; onDone: () => Promise<void>; message: (error: unknown) => string
}) {
  const t = TEXT[language]
  const blocks = questionnaireBlocks(language)
  const labels = questionnaireLabels(language)
  const [answers, setAnswers] = useState(initial ?? {})
  const [index, setIndex] = useState(() => Math.max(0, blocks.findIndex(block => !initial?.[block.id])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [index])

  const block = blocks[index]
  const current = answers[block.id] ?? {}
  const firstQuestion = blocks.slice(0, index).reduce((count, item) => count + item.questions.length, 1)
  const last = block.id === 'open_questions'

  function setAnswer(id: string, value: number | string) {
    setAnswers(previous => ({ ...previous, [block.id]: { ...previous[block.id], [id]: value } }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!last && block.questions.some(question => current[question.id] === undefined)) {
      setError(t.answerAll)
      return
    }
    const payload = Object.fromEntries(block.questions.map(question => [question.id, current[question.id] ?? '']))
    setBusy(true)
    setError('')
    try {
      await call('me/questionnaire', 'PUT', { block: block.id, answers: payload })
      if (last) await onDone()
      else setIndex(value => value + 1)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  return <Card className="mx-auto max-w-3xl">
    <CardHeader>
      <CardTitle role="heading" aria-level={1} className="text-xl">{t.questionnaireTitle}</CardTitle>
      <CardDescription>{t.questionnaireText}</CardDescription>
    </CardHeader>
    <CardContent>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <h2 ref={heading} tabIndex={-1} className="font-semibold">{labels.block} {String.fromCharCode(65 + index)} · {block.title}</h2>
        {block.instruction && <p className="text-sm text-muted-foreground">{block.instruction}</p>}
        <fieldset disabled={busy} className="min-w-0">
          <FieldGroup>
            {block.questions.map((question, offset) => {
              const value = current[question.id]
              const id = `study-question-${question.id}`
              const number = firstQuestion + offset
              if (last) return <Field key={id}>
                <FieldLabel htmlFor={id}>{number}. {question.label}</FieldLabel>
                <Textarea id={id} value={typeof value === 'string' ? value : ''} maxLength={5000} onChange={event => setAnswer(question.id, event.target.value)} />
              </Field>
              if (question.options) return <Field key={id}>
                <FieldLabel id={id}>{number}. {question.label}</FieldLabel>
                <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-x-4 gap-y-2">
                  {question.options.map(([option, label]) => <label key={option} className="flex items-center gap-2 text-sm">
                    <input type="radio" name={id} checked={value === option} onChange={() => setAnswer(question.id, option)} />
                    {label}
                  </label>)}
                </div>
              </Field>

              const tlx = block.id === 'tlx' ? TLX[language][question.id as TlxScale] : null
              const scale = labels.agreement
              return <Field key={id}>
                <FieldLabel>{number}. {tlx?.title ?? question.label}</FieldLabel>
                {tlx && <p className="text-sm text-muted-foreground">{question.label}</p>}
                <ScaleButtons compact={!!tlx} value={typeof value === 'number' ? value : null}
                  onChange={rating => setAnswer(question.id, rating)} values={tlx ? tlxSteps : ratingSteps} label={question.label}
                  low={tlx?.low ?? `1 · ${scale[0]}`} high={tlx?.high ?? `5 · ${scale[1]}`} />
              </Field>
            })}
          </FieldGroup>
        </fieldset>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="flex justify-between gap-3">
          {index > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(''); setIndex(value => value - 1) }}>{t.previous}</Button>}
          <Button className="ml-auto" type="submit" disabled={busy}>{last ? t.submit : t.codeSubmit}</Button>
        </div>
      </form>
    </CardContent>
  </Card>
}
