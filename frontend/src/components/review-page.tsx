import { ReviewProgressList } from '@/components/review-results-page'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, FolderOpen, MessageSquare, CheckCheck } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { belowThreshold, type Candidate } from '@/lib/study-selection'

type Entry={tags:Record<string,unknown>;position:number;name:string;osm_type:string;osm_id:string;requires_review:boolean;status:string|null;initial_code:string|null;initial_cert:number|null;revealed_at:string|null;final_code:string|null;certainty:number|null;comment:string|null;result:{confidence?:number;prediction:{category:string;explanation:string;evidence:string[];uncertainty:string};probabilities?:Record<string,number>}|null;clues:Record<string,{text:string}>;snapshot:{texts:Record<string,string>;images:Record<string,unknown>};messages:{question:string;answer:string;model:string}[]|null}
type Session={completed?:boolean;name:string;model:string;settings:{variant:string;threshold:number;thresholds:Record<string,number>}|null;items:Entry[]}
const codes='ABCDEFGHIJKLMNOPQRSTU'.split('')
const sections=['Land- und Forstwirtschaft, Fischerei','Bergbau','Verarbeitendes Gewerbe','Energieversorgung','Wasser, Abwasser und Entsorgung','Baugewerbe','Handel','Verkehr und Lagerei','Gastgewerbe','Information und Kommunikation','Finanz- und Versicherungsleistungen','Grundstücks- und Wohnungswesen','Freiberufliche, wissenschaftliche und technische Dienstleistungen','Sonstige wirtschaftliche Dienstleistungen','Öffentliche Verwaltung','Erziehung und Unterricht','Gesundheits- und Sozialwesen','Kunst, Unterhaltung und Erholung','Sonstige Dienstleistungen','Private Haushalte','Exterritoriale Organisationen']
async function api(path:string,method='GET',body?:unknown){const r=await fetch('/api/'+path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const value=await r.json().catch(()=>null);if(!r.ok)throw new Error(typeof value?.detail==='string'?value.detail:`Anfrage fehlgeschlagen (${r.status})`);return value}
function CodeSelect({value,onChange,label}:{value:string;onChange:(v:string)=>void;label:string}){return <Field><FieldLabel>{label}</FieldLabel><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue placeholder="Klasse wählen" /></SelectTrigger><SelectContent><SelectGroup>{codes.map((code,index)=><SelectItem key={code} value={code}>{code} · {sections[index]}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>}
function ReviewImage({src,label}:{src:string;label:string}){
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading')
 const [zoom,setZoom]=useState(100)
 const dragPosition = useRef({x:0,y:0})
 const attachWheelZoom = useCallback((viewport: HTMLDivElement | null) => {
  if(!viewport)return
  function zoomWithWheel(event: WheelEvent){
   if(event.ctrlKey || event.deltaY===0)return
   event.preventDefault()
   setZoom(value=>Math.max(100,Math.min(300,value-Math.sign(event.deltaY)*10)))
  }
  viewport.addEventListener('wheel',zoomWithWheel,{passive:false})
  return ()=>viewport.removeEventListener('wheel',zoomWithWheel)
 },[])

 return <Dialog onOpenChange={open=>{if(open)setZoom(100)}}>
  {status==='loading'&&<div role="status" className="mt-2 overflow-hidden rounded-md bg-muted">
   <span className="sr-only">{label} wird geladen</span>
   <div aria-hidden="true" className="h-2 w-full bg-primary/60 motion-safe:animate-pulse" />
  </div>}
  {status==='error'&&<p role="status" className="mt-2 text-sm text-muted-foreground">Bild konnte nicht geladen werden.</p>}
  <DialogTrigger asChild>
   <button type="button" className={status==='ready'?'mt-2 block w-full cursor-zoom-in rounded-lg':'hidden'} disabled={status!=='ready'} aria-label={`${label} vergrößern`}>
    <img className="w-full rounded-lg" src={src} alt={label} onLoad={()=>setStatus('ready')} onError={()=>setStatus('error')}/>
   </button>
  </DialogTrigger>
  <DialogContent className="sm:max-w-5xl" aria-describedby={undefined}>
   <DialogTitle>{label}</DialogTitle>
   <div className="flex items-center gap-3">
    <FieldLabel htmlFor="review-image-zoom">Zoom</FieldLabel>
    <Input id="review-image-zoom" className="w-40" type="range" min="100" max="300" step="10" value={zoom} onChange={event=>setZoom(Number(event.target.value))}/>
    <output htmlFor="review-image-zoom">{zoom} %</output>
   </div>
   <div ref={attachWheelZoom} className="max-h-[70vh] min-w-0 overflow-auto rounded-md border" tabIndex={0} role="region" aria-label="Zoombare Bildansicht">
    <img className="max-w-none cursor-grab select-none active:cursor-grabbing" style={{width:`${zoom}%`}} src={src} alt={label} draggable={false}
     onPointerDown={event=>{
      if(event.pointerType!=='mouse' || event.button!==0)return
      dragPosition.current={x:event.clientX,y:event.clientY}
      event.currentTarget.setPointerCapture(event.pointerId)
     }}
     onPointerMove={event=>{
      if(!(event.buttons&1) || !event.currentTarget.hasPointerCapture(event.pointerId))return
      const {x,y}=dragPosition.current
      event.currentTarget.parentElement?.scrollBy(x-event.clientX,y-event.clientY)
      dragPosition.current={x:event.clientX,y:event.clientY}
     }}/>
   </div>
  </DialogContent>
 </Dialog>
}

export function ReviewPage({isAdmin,username,creating=false}:{isAdmin:boolean;username:string;creating?:boolean}){
 const [candidates,setCandidates]=useState<Candidate[]|null>(null)
 const [revision,setRevision]=useState(0)
 const [detail,setDetail]=useState<Entry|null>(null)
 const [runs,setRuns]=useState<{id:string;name:string;model:string}[]>([]),[id,setId]=useState(''),[session,setSession]=useState<Session|null>(null),[selected,setSelected]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('open'),[threshold,setThreshold]=useState(80),[sectionMode,setSectionMode]=useState(false),[thresholds,setThresholds]=useState<Record<string,number>>({}),[code,setCode]=useState(''),[certainty,setCertainty]=useState(''),[comment,setComment]=useState(''),[question,setQuestion]=useState('')
 useEffect(()=>{
  if(!creating)return
  let active=true
  api('classification/runs').then(async first=>{
   const remaining = Array.from({length:Math.max(0, Math.ceil(first.total/25)-1)}, (_,index)=>25*(index+1))
   const pages = await Promise.all(remaining.map(offset=>api(`classification/runs?offset=${offset}`)))
   if(active)setRuns([...first.items,...pages.flatMap(page=>page.items)])
  }).catch(e=>{if(active)setError(e.message)})
  return()=>{active=false}
 },[creating])
 async function refresh(runId=id,position=selected){const value:Session=await api(`review/${runId}`);setSession(value);setRevision(v=>v+1);if(position!==null){const d=await api(`review/${runId}?position=${position}`);setDetail(d.items[0]??null)}return value}
 async function load(runId:string){setBusy(true);setError('');setSelected(null);setDetail(null);setId(runId);setSession(null);setCandidates(null);try{await Promise.all([refresh(runId),creating && api(`study/admin/runs/${runId}/candidates`).then(value=>setCandidates(value.items))])}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setBusy(false)}}
 async function configure(){setBusy(true);setError('');try{await api(`review/${id}`,'PUT',{variant:'A',threshold:threshold/100,thresholds:sectionMode?Object.fromEntries(Object.entries(thresholds).map(([key,value])=>[key,value/100])):{}});window.location.hash = 'review'}catch(e){setError(e instanceof Error?e.message:'Fehler')}finally{setBusy(false)}}
 async function deleteReview(runId:string, name:string){
  if(!window.confirm(`Prüfung „${name}“ und alle dazu gespeicherten Prüfentscheidungen dauerhaft löschen?`))return
  setBusy(true)
  setError('')
  try{
   await api(`review/${runId}`,'DELETE')
   if(id===runId){
    setId('')
    setSession(null)
    setSelected(null)
    setDetail(null)
   }
   setRevision(value=>value+1)
  }catch(e){setError(e instanceof Error?e.message:'Löschen fehlgeschlagen')}
  finally{setBusy(false)}
 }
 async function act(action:string,extra:object={}){
  if(selected===null)return
  setBusy(true)
  setError('')
  try{
   await api(`review/${id}/${selected}`,'POST',{action,...extra})
   const updated=await refresh(id,action==='save'?null:selected)
   if(action==='save'){
    if(following&&!updated.completed)await open(following)
    else setSelected(null)
   }
  }catch(e){setError(e instanceof Error?e.message:'Fehler')}
  finally{setBusy(false)}
 }
 function open(item:Entry){setDetail(null);setSelected(item.position);setCode(item.final_code??'');setCertainty(item.certainty?String(item.certainty):'');setComment(item.comment??'');setQuestion('');setError('');return api(`review/${id}/${item.position}`,'POST',{action:'open'}).then(()=>api(`review/${id}?position=${item.position}`)).then(v=>setDetail(v.items[0]??null)).catch(e=>setError(e.message))}
 async function exportData(){try{const value=await api(`review/${id}/export`);const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`pruefstation-${id}.json`;a.click();URL.revokeObjectURL(url)}catch(e){setError(e instanceof Error?e.message:'Export fehlgeschlagen')}}
 const manualCount = candidates?.filter(item => {
  const cutoff = sectionMode && item.ai_code ? thresholds[item.ai_code] ?? threshold : threshold
  return item.ai_code === 'UNK' || item.confidence === null || belowThreshold(item, cutoff / 100)
 }).length
 const item=detail?.position===selected?detail:null,blind=session?.settings?.variant==='B'&&!item?.revealed_at
 const proposedSection=sections[codes.indexOf(item?.result?.prediction.category??'')]
 const queue=session?.items.filter(row=>isAdmin||row.requires_review)??[],done=queue.filter(row=>row.requires_review&&row.status==='saved').length
 const following=item?queue[queue.findIndex(row=>row.position===item.position)+1]:undefined
 const visible=queue.filter(row=>filter==='all'||filter==='open'&&row.requires_review&&row.status!=='saved'||filter==='saved'&&row.status==='saved'||filter==='auto'&&!row.requires_review||filter==='deferred'&&row.status==='deferred')
 const next=queue.find(row=>row.position!==(item?.position)&&row.requires_review&&row.status!=='saved'&&row.status!=='deferred')
 return <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 p-4 lg:p-8"><div className="flex items-center justify-between gap-3"><div><h1 className="text-xl font-semibold tracking-tight">{creating?'Neue Prüfung anlegen':'Prüfstation'}</h1><p className="mt-1 text-xs text-muted-foreground">{creating ? 'Klassifikationslauf auswählen und Prüfregeln festlegen' : item ? session?.name : 'Unternehmen prüfen und Entscheidungen dokumentieren'}</p></div>{!creating&&session?.settings&&<Button variant="outline" size="sm" onClick={exportData}><Download data-icon="inline-start" />Export</Button>}</div>{error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
 {!creating&&session?.completed&&<Alert><AlertDescription>Prüfung abgeschlossen. <a className="underline" href="#review-completed">Gespeicherte Ergebnisse öffnen</a></AlertDescription></Alert>}
 {creating&&<Card className="gap-0 py-4 shadow-none"><CardContent className="flex flex-wrap items-center gap-3"><span className="flex items-center gap-2 text-sm font-medium"><FolderOpen className="size-4 text-muted-foreground" />Lauf</span><Select value={id} onValueChange={load} disabled={busy}><SelectTrigger className="w-full sm:max-w-lg" aria-label="Lauf auswählen"><SelectValue placeholder="Lauf auswählen" /></SelectTrigger><SelectContent><SelectGroup>{runs.map(run=><SelectItem key={run.id} value={run.id}>{run.name} · {run.model}</SelectItem>)}</SelectGroup></SelectContent></Select></CardContent></Card>}
 {creating&&session&&!session.settings&&<Card><CardHeader><CardTitle>Prüfung einrichten</CardTitle><CardDescription>Für angemeldete Nutzer freigeben. Die Regeln werden mit Beginn der Prüfung festgeschrieben.</CardDescription></CardHeader><CardContent><FieldGroup><Field><FieldLabel htmlFor="review-threshold">Konfidenzschwelle: {threshold} %</FieldLabel><Input id="review-threshold" type="range" min="0" max="100" value={threshold} onChange={e=>setThreshold(Number(e.target.value))}/><p className="text-sm text-muted-foreground">Fälle unter der Schwelle, ohne Konfidenz oder mit der Vorhersage UNK werden manuell geprüft.</p></Field><Button variant="outline" onClick={()=>setSectionMode(v=>!v)}>{sectionMode?'Globale Schwelle verwenden':'Schwellen je Klasse festlegen'}</Button>{sectionMode&&<div className="grid grid-cols-3 gap-3 sm:grid-cols-7">{codes.map(c=><Field key={c}><FieldLabel htmlFor={`threshold-${c}`}>{c} (%)</FieldLabel><Input id={`threshold-${c}`} type="number" min="0" max="100" value={thresholds[c]??threshold} onChange={e=>setThresholds(v=>({...v,[c]:Number(e.target.value)}))}/></Field>)}</div>}<p className="text-sm font-medium" aria-live="polite">{manualCount === undefined ? (busy ? 'Fallzahl wird geladen …' : 'Fallzahl nicht verfügbar.') : `${manualCount} von ${candidates?.length} abgeschlossenen Fällen müssen manuell geprüft werden.`}</p><Button disabled={busy} onClick={configure}>Prüfung anlegen</Button></FieldGroup></CardContent></Card>}
 {!creating&&!item&&<ReviewProgressList completed={false} username={username} revision={revision} onResume={load} onDelete={isAdmin?deleteReview:undefined} busy={busy}/>}
 {creating&&session?.settings&&<Alert><AlertDescription>Für diesen Lauf ist bereits eine Prüfung angelegt. <a className="underline" href="#review">Laufende Prüfungen öffnen</a></AlertDescription></Alert>}
 {!creating&&session?.settings&&<><div className="flex flex-col gap-3 rounded-xl border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm"><span><strong className="tabular-nums">{session.items.filter(row=>row.requires_review).length}</strong> <span className="text-muted-foreground">zu prüfen</span></span><span><strong className="tabular-nums">{session.items.filter(row=>!row.requires_review).length}</strong> <span className="text-muted-foreground">automatisch</span></span><span className="flex items-center gap-2"><CheckCheck className="size-4 text-primary"/><strong className="tabular-nums">{done}</strong> <span className="text-muted-foreground">gespeichert</span></span></div><div className="flex items-center gap-3"><Badge variant="secondary">{session.settings.variant==='B'?'Eigene Einschätzung zuerst':'KI zuerst'}</Badge><span className="text-xs text-muted-foreground">Schwelle {Math.round(session.settings.threshold*100)} %{Object.keys(session.settings.thresholds).length>0?' · je Klasse':''}</span><Progress className="w-24" value={session.items.filter(row=>row.requires_review).length?done/session.items.filter(row=>row.requires_review).length*100:100} aria-label="Prüffortschritt"/></div></div>
 {!item?<Card className="shadow-none"><CardHeader><CardTitle>Arbeitsliste</CardTitle><CardDescription>{visible.length} Unternehmen</CardDescription></CardHeader><CardContent className="flex flex-col gap-4"><Select value={filter} onValueChange={setFilter}><SelectTrigger className="sm:w-64" aria-label="Prüffälle filtern"><SelectValue/></SelectTrigger><SelectContent><SelectGroup>{[['open','Offen'],['all','Alle'],['saved','Gespeichert'],['deferred','Zurückgestellt'],...(isAdmin?[['auto','Automatisch']]:[])].map(([v,label])=><SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select><Table><TableHeader><TableRow><TableHead>Unternehmen</TableHead>{session.settings.variant==='A'&&<><TableHead>KI-Klasse</TableHead><TableHead>Konfidenz</TableHead></>}<TableHead>Status</TableHead><TableHead/></TableRow></TableHeader><TableBody>{visible.map(row=><TableRow key={row.position}><TableCell className="py-4"><button className="text-left font-medium hover:underline" disabled={busy} onClick={()=>open(row)}>{row.name}</button><p className="text-xs text-muted-foreground">{row.osm_type}_{row.osm_id}</p></TableCell>{session.settings?.variant==='A'&&<><TableCell><Badge variant="secondary">{row.result?.prediction.category??'–'}</Badge></TableCell><TableCell>{typeof row.result?.confidence==='number'?`${(row.result.confidence*100).toFixed(1)} %`:'–'}</TableCell></>}<TableCell><Badge variant="outline">{row.status==='saved'?'Gespeichert':row.status==='deferred'?'Zurückgestellt':row.requires_review?'Offen':'Automatisch'}</Badge></TableCell><TableCell className="text-right"><Button disabled={busy} size="sm" variant="ghost" onClick={()=>open(row)}>Prüfen<ChevronRight data-icon="inline-end"/></Button></TableCell></TableRow>)}{!visible.length&&<TableRow><TableCell colSpan={5}>Keine passenden Fälle.</TableCell></TableRow>}</TableBody></Table></CardContent></Card>:<><div className="flex flex-wrap items-center justify-between gap-3"><Button variant="outline" disabled={busy} onClick={()=>setSelected(null)}><ArrowLeft data-icon="inline-start"/>Arbeitsliste</Button><div className="min-w-0 flex-1 sm:px-3"><h2 className="text-lg font-semibold tracking-tight">{item.name}</h2><p className="mt-1 text-xs text-muted-foreground">{item.osm_type}_{item.osm_id} · Fall {queue.findIndex(row=>row.position===item.position)+1} von {queue.length}</p></div><div className="flex gap-2"><Button variant="outline" disabled={busy||queue.findIndex(r=>r.position===item.position)<=0} onClick={()=>open(queue[queue.findIndex(r=>r.position===item.position)-1])} aria-label="Vorheriger Fall"><ChevronLeft data-icon="inline-start"/>Zurück</Button><Button variant="outline" disabled={busy||!following} onClick={()=>following&&open(following)} aria-label="Nächster Fall">Weiter<ChevronRight data-icon="inline-end"/></Button></div></div>
 <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)]"><Card className="min-w-0 gap-4 shadow-none xl:sticky xl:top-4"><CardHeader><CardTitle>Quellen</CardTitle><CardDescription>Gespeicherte Laufquellen · OSM-Tags aus Moneta</CardDescription></CardHeader><CardContent><Tabs defaultValue="texts"><TabsList className="w-full"><TabsTrigger value="texts">Texte</TabsTrigger><TabsTrigger value="images">Bilder</TabsTrigger><TabsTrigger value="tags">OSM-Tags</TabsTrigger><TabsTrigger value="clues" disabled={blind}>Hinweise</TabsTrigger></TabsList><TabsContent value="texts" className="max-h-[65vh] overflow-y-auto pr-2">{Object.entries(item.snapshot.texts).map(([source,text])=><section key={source} className="border-b py-5 last:border-0"><h3 className="font-medium">{source}</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{text}</p></section>)}{!Object.keys(item.snapshot.texts).length&&<p className="py-4 text-sm text-muted-foreground">Keine Texte im Lauf enthalten.</p>}</TabsContent><TabsContent value="tags" className="max-h-[65vh] overflow-y-auto"><Table><TableBody>{Object.entries(item.tags??{}).map(([key,value])=><TableRow key={key}><TableCell>{key}</TableCell><TableCell>{String(value)}</TableCell></TableRow>)}</TableBody></Table></TabsContent><TabsContent value="images" className="max-h-[70vh] overflow-y-auto pr-2">{['satellite','osm'].map(kind=><section key={kind} className="mt-4"><h3 className="font-medium">{kind==='satellite'?'Satellitenbild':'OSM-Karte'}</h3>{item.snapshot.images[kind]?<ReviewImage key={`${id}/${item.position}/${kind}`} src={`/api/review/${id}/${item.position}/images/${kind}`} label={kind==='satellite'?'Satellitenbild':'OSM-Karte'}/>:<p className="py-2 text-sm text-muted-foreground">Nicht vorhanden.</p>}</section>)}</TabsContent><TabsContent value="clues" className="max-h-[65vh] overflow-y-auto pr-2">{Object.entries(item.clues).map(([source,clue])=><section className="mt-4" key={source}><h3 className="font-medium">{source}</h3><p className="whitespace-pre-wrap text-sm">{clue.text}</p></section>)}{!Object.keys(item.clues).length&&<p className="py-4 text-sm text-muted-foreground">Keine gesonderten Quellenanalysen gespeichert.</p>}</TabsContent></Tabs></CardContent></Card>
 <div className="flex flex-col gap-4">{blind?<Card><CardHeader><CardTitle>Eigene Einschätzung</CardTitle><CardDescription>Beurteile zunächst die Quellen.</CardDescription></CardHeader><CardContent><FieldGroup><CodeSelect value={code} onChange={setCode} label="WZ-Klasse"/><Field><FieldLabel htmlFor="initial-cert">Sicherheit (1–5)</FieldLabel><div id="initial-cert" role="group" aria-label="Sicherheit" className="flex gap-2">{[1,2,3,4,5].map(value=><Button type="button" key={value} variant={certainty===String(value)?'default':'outline'} className="flex-1" aria-pressed={certainty===String(value)} onClick={()=>setCertainty(String(value))}>{value}</Button>)}</div><p className="text-xs text-muted-foreground">1 · unsicher <span className="float-right">5 · sehr sicher</span></p></Field><Button disabled={busy||session?.completed||!code||!certainty} onClick={()=>act('reveal',{code,certainty:Number(certainty)})}>Einschätzung speichern und KI anzeigen</Button></FieldGroup></CardContent></Card>:<><Card className="shadow-none"><CardHeader><CardTitle>KI-Vorschlag</CardTitle><div className="mt-2 flex items-center gap-3"><Badge className="shrink-0 px-4 py-1 text-2xl">{item.result?.prediction.category??'–'}</Badge>{proposedSection&&<span className="text-base font-medium">{proposedSection}</span>}</div><CardDescription>Konfidenz: {typeof item.result?.confidence==='number'?`${(item.result.confidence*100).toFixed(1)} %`:'nicht vorhanden'}</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">{item.initial_code&&<p className="text-sm">Ersturteil: {item.initial_code} · Sicherheit {item.initial_cert}/5</p>}<h3 className="border-t pt-3 font-semibold">Begründung</h3><p className="whitespace-pre-wrap text-sm leading-relaxed">{item.result?.prediction.explanation||'Keine Textbegründung gespeichert.'}</p>{item.result?.prediction.evidence?.map((text,index)=><p className="text-sm text-muted-foreground" key={index}>{text}</p>)}{item.result?.prediction.uncertainty&&<p className="text-sm">Unsicherheit: {item.result.prediction.uncertainty}</p>}</CardContent></Card>
 <Card className="border-primary/25 shadow-none"><CardHeader><CardTitle className="flex items-center gap-2"><MessageSquare className="size-4 text-primary"/>KI-Chat</CardTitle><CardDescription>Zusätzlicher Modellaufruf; es können Kosten entstehen.</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">{item.messages?.map((message,index)=><div key={index} className="flex flex-col gap-2 border-b pb-3"><p className="text-sm font-medium">{message.question}</p><p className="whitespace-pre-wrap text-sm">{message.answer}</p><p className="text-xs text-muted-foreground">{message.model}</p></div>)}<div className="flex flex-wrap gap-2">{['Was spricht gegen diese Klasse?','Welche Quellen stützen den Vorschlag?'].map(q=><Button key={q} size="sm" variant="outline" onClick={()=>setQuestion(q)}>{q}</Button>)}</div><Field><FieldLabel htmlFor="review-question">Frage</FieldLabel><Input id="review-question" value={question} maxLength={2000} onChange={e=>setQuestion(e.target.value)}/></Field><Button disabled={busy||session?.completed||!question.trim()} onClick={()=>act('chat',{question})}>{busy?'Wird verarbeitet …':'Kostenpflichtig fragen'}</Button></CardContent></Card>
 <Card className="border-primary/25 shadow-none"><CardHeader><CardTitle>Deine Entscheidung</CardTitle></CardHeader><CardContent><FieldGroup><Button variant="outline" onClick={()=>setCode(item.result?.prediction.category??'')}>KI-Klasse übernehmen</Button><CodeSelect value={code} onChange={setCode} label="Endgültige WZ-Klasse"/><Field><FieldLabel htmlFor="final-cert">Sicherheit (1–5)</FieldLabel><div id="final-cert" role="group" aria-label="Sicherheit" className="flex gap-2">{[1,2,3,4,5].map(value=><Button type="button" key={value} variant={certainty===String(value)?'default':'outline'} className="flex-1" aria-pressed={certainty===String(value)} onClick={()=>setCertainty(String(value))}>{value}</Button>)}</div><p className="text-xs text-muted-foreground">1 · unsicher <span className="float-right">5 · sehr sicher</span></p></Field><Field><FieldLabel htmlFor="review-comment">Kommentar</FieldLabel><Textarea className="min-h-24" id="review-comment" value={comment} maxLength={5000} onChange={e=>setComment(e.target.value)}/></Field>{item.status==='saved'&&<Badge>Gespeichert · {item.final_code} · {item.certainty}/5</Badge>}<div className="flex flex-wrap gap-2"><Button disabled={busy||session?.completed||!code||!certainty} onClick={()=>act('save',{code,certainty:Number(certainty),comment})}>Entscheidung speichern</Button><Button variant="outline" disabled={busy||session?.completed} onClick={()=>act('defer',{comment})}>Zurückstellen</Button>{next&&<Button variant="outline" disabled={busy} onClick={()=>open(next)}>Nächster offener Fall</Button>}</div></FieldGroup></CardContent></Card></>}</div></div></>}
 </>}
 </div>
}
