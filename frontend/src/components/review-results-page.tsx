import { useEffect, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Progress } from '@/components/ui/progress'
import { PrecisionRecallChart } from '@/components/precision-recall-chart'
import { normalize } from '@/lib/analysis'

export type ReviewProgress={run_id:string;user_id:number;username:string;name:string;model:string;variant:string;started_at:string|null;updated_at:string|null;manual:number;saved:number;open:number;unclassified:number;completed:boolean}
async function request(path: string, method: 'GET' | 'DELETE' = 'GET') {
 const response = await fetch('/api/' + path, { method })
 if (!response.ok) {
  const body = await response.json().catch(() => null)
  throw new Error(body?.detail ?? (method === 'DELETE' ? 'Löschen fehlgeschlagen.' : 'Laden fehlgeschlagen.'))
 }
 return response.json()
}
export function ReviewProgressList({completed,onResume,revision=0,username,onDelete,busy=false}:{completed:boolean;onResume?:(id:string)=>void;revision?:number;username?:string;onDelete?:(id:string,name:string)=>void;busy?:boolean}){
 const [rows,setRows]=useState<ReviewProgress[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 useEffect(()=>{let active=true;request('review-progress?include_new=true').then(value=>{if(active){setRows(value.items);setError('')}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[revision])
 const entries=rows.filter(row=>row.completed===completed)
 return <Card className="shadow-none"><CardHeader><CardTitle>{completed?'Abgeschlossene Prüfungen':'Laufende Prüfungen'}</CardTitle><CardDescription>{completed?'Gespeicherte Durchläufe nach Nutzer.':'Offene und zurückgestellte Fälle bleiben gespeichert.'}</CardDescription></CardHeader><CardContent>{error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}<Table><TableHeader><TableRow><TableHead>Lauf</TableHead><TableHead>Nutzer</TableHead><TableHead>Fortschritt</TableHead><TableHead>Zuletzt bearbeitet</TableHead><TableHead/></TableRow></TableHeader><TableBody>{entries.map((row, index) => {
  const resume = !completed && row.username === username ? onResume : undefined
  return <TableRow
   key={`${row.run_id}/${row.user_id}`}
   className={resume && !busy ? 'cursor-pointer' : undefined}
   onClick={resume && !busy ? event => {
    if (event.target instanceof Element && !event.target.closest('button')) resume(row.run_id)
   } : undefined}
  ><TableCell className="py-4"><>{resume ? <button type="button" className="text-left font-medium hover:underline" disabled={busy} onClick={()=>resume(row.run_id)}>{row.name}</button> : <span className="font-medium">{row.name}</span>}</><p className="mt-1 text-xs text-muted-foreground">{row.model} · Ablauf {row.variant}</p></TableCell><TableCell>{row.username}</TableCell><TableCell><span className="text-xs tabular-nums">{row.saved} / {row.manual}</span><Progress className="mt-2 w-24" value={row.manual?row.saved/row.manual*100:100} aria-label="Gespeicherte Entscheidungen"/>{row.unclassified>0&&<p className="mt-1 text-xs text-muted-foreground">{row.unclassified} noch nicht klassifiziert</p>}</TableCell><TableCell className="text-xs text-muted-foreground">{row.updated_at ? new Date(row.updated_at).toLocaleString('de-DE') : '?'}</TableCell><TableCell className="text-right">{completed?<Button variant="outline" size="sm" onClick={()=>{window.location.hash=`review-completed/${row.run_id}/${row.user_id}`}}>Ergebnisse</Button>:row.username===username?<Badge variant="outline">{row.started_at ? 'Begonnen' : 'Bereit'}</Badge>:<Badge variant="outline">In Bearbeitung</Badge>}{!completed&&onDelete&&entries.findIndex(entry=>entry.run_id===row.run_id)===index&&<Button type="button" className="ml-2" size="sm" variant="destructive" disabled={busy} aria-label={`Prüfung ${row.name} löschen`} onClick={()=>onDelete(row.run_id,row.name)}>Löschen</Button>}</TableCell></TableRow>
 })}{!entries.length&&<TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{loading?'Wird geladen …':completed?'Noch keine abgeschlossenen Prüfungen.':'Keine laufenden Prüfungen.'}</TableCell></TableRow>}</TableBody></Table></CardContent></Card>
}
type ResultItem={position:number;name:string;reference:string;ai:string;confidence?:number|null;final_code:string;initial_code:string|null;certainty:number;comment:string}
type Evaluation={name:string;model:string;username:string;items:ResultItem[];metrics:{human_total:number;human_correct:number;human_wrong:number;ai_correct_same_cases:number;fixed:number;harmed:number;both_correct:number;both_wrong:number;initial_total:number;initial_correct:number;overall_total:number;overall_correct:number;ai_overall_correct:number;classes:{code:string;n:number;correct:number}[]}}
const rate=(correct:number,total:number)=>total?`${(correct/total*100).toFixed(1)} %`:'–'
export function ReviewResultsPage({evaluation=false,canDelete=false}:{evaluation?:boolean;canDelete?:boolean}){
 const [rows,setRows]=useState<ReviewProgress[]>([]),[result,setResult]=useState<Evaluation|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 const [deleting, setDeleting] = useState(false)

 async function deleteReview(runId: string, name: string) {
  if (!window.confirm(`Prüfung „${name}“ und alle dazu gespeicherten Prüfentscheidungen aller Nutzer dauerhaft löschen?`)) return
  setDeleting(true)
  setError('')
  try {
   await request(`review/${runId}`, 'DELETE')
   setRows(current => current.filter(row => row.run_id !== runId))
  } catch (error) {
   setError(error instanceof Error ? error.message : 'Löschen fehlgeschlagen.')
  } finally {
   setDeleting(false)
  }
 }

 async function load(runId:string,userId:string){setError('');setResult(null);setLoading(true);try{setResult(await request(`review-evaluation/${runId}/${userId}`))}catch(e){setError(e instanceof Error?e.message:'Laden fehlgeschlagen.')}finally{setLoading(false)}}
 useEffect(()=>{let active=true;request('review-progress').then(value=>{if(active)setRows(value.items.filter((row:ReviewProgress)=>row.completed))}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[])
 useEffect(()=>{const update=()=>{const [,run,user]=window.location.hash.split('/');if(run&&user)void load(run,user);else setResult(null)};update();window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update)},[])
 return <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 lg:p-8"><header className="flex items-center justify-between"><h1 className="text-xl font-semibold">{evaluation?'Evaluation':'Abgeschlossene Prüfungen'}</h1>{result&&<Button variant="outline" onClick={()=>{window.location.hash=evaluation?'evaluation':'review-completed'}}>Zur Übersicht</Button>}</header>{error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}{loading?<p role="status" className="text-sm text-muted-foreground">Auswertung wird geladen …</p>:!result?<Card><CardHeader><CardTitle>{evaluation?'Prüfdurchlauf auswählen':'Fertige Durchläufe'}</CardTitle><CardDescription>Ein Eintrag entspricht einem Lauf und einer prüfenden Person.</CardDescription></CardHeader><CardContent><Table><TableHeader><TableRow><TableHead>Lauf</TableHead><TableHead>Nutzer</TableHead><TableHead>Entscheidungen</TableHead><TableHead/></TableRow></TableHeader><TableBody>{rows.map((row, index) => <TableRow key={`${row.run_id}/${row.user_id}`}>
   <TableCell className="py-4">{row.name}<p className="mt-1 text-xs text-muted-foreground">{row.model}</p></TableCell>
   <TableCell>{row.username}</TableCell>
   <TableCell>{row.saved} / {row.manual}</TableCell>
   <TableCell>
    <div className="flex gap-2">
     <Button variant="outline" size="sm" disabled={deleting} onClick={() => { window.location.hash = `${evaluation ? 'evaluation' : 'review-completed'}/${row.run_id}/${row.user_id}` }}>{evaluation ? 'Auswerten' : 'Ergebnisse'}</Button>
     {canDelete && rows.findIndex(entry => entry.run_id === row.run_id) === index &&
      <Button variant="destructive" size="sm" disabled={deleting} aria-label={`Prüfung ${row.name} löschen`} onClick={() => deleteReview(row.run_id, row.name)}>Löschen</Button>}
    </div>
   </TableCell>
  </TableRow>)}{!rows.length&&<TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Noch keine abgeschlossenen Prüfungen.</TableCell></TableRow>}</TableBody></Table></CardContent></Card>:<><div><h2 className="font-semibold">{result.name} · {result.username}</h2><p className="mt-1 text-xs text-muted-foreground">{result.model} · {result.metrics.human_total} manuelle Entscheidungen · {result.metrics.overall_total} Fälle im gesamten Ablauf</p></div>{evaluation&&<><PrecisionRecallChart items={normalize(result.items.map(item=>({reference:item.reference,prediction:item.ai,confidence:item.confidence}))).items} scope="Manuell geprüfte Fälle des Durchlaufs" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[['Mensch · Accuracy',rate(result.metrics.human_correct,result.metrics.human_total)],['Mensch · richtig',result.metrics.human_correct],['Mensch · falsch',result.metrics.human_wrong],['KI · dieselben Prüffälle',rate(result.metrics.ai_correct_same_cases,result.metrics.human_total)]].map(([label,value])=><Card key={label}><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums">{value}</CardTitle></CardHeader></Card>)}</div><Card><CardHeader><CardTitle>Veränderung durch die Prüfung</CardTitle><CardDescription>Vergleich auf denselben manuell geprüften Fällen.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[['KI-Fehler korrigiert',result.metrics.fixed],['Korrekten Vorschlag falsch geändert',result.metrics.harmed],['Beide richtig',result.metrics.both_correct],['Beide falsch',result.metrics.both_wrong]].map(([label,value])=><div key={label}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}</CardContent></Card><Card><CardHeader><CardTitle>Gesamter Ablauf</CardTitle><CardDescription>Manuelle Entscheidungen ersetzen die KI nur bei zugewiesenen Prüffällen. Automatische Fälle behalten die KI-Klasse.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-3"><div><p className="text-sm text-muted-foreground">Vor Prüfung · KI</p><p className="mt-2 text-xl font-semibold">{rate(result.metrics.ai_overall_correct,result.metrics.overall_total)}</p></div><div><p className="text-sm text-muted-foreground">Nach Prüfung · Mensch + KI</p><p className="mt-2 text-xl font-semibold">{rate(result.metrics.overall_correct,result.metrics.overall_total)}</p></div><div><p className="text-sm text-muted-foreground">Insgesamt falsch</p><p className="mt-2 text-xl font-semibold">{result.metrics.overall_total-result.metrics.overall_correct} / {result.metrics.overall_total}</p></div></CardContent></Card>{result.metrics.initial_total>0&&<Card><CardHeader><CardTitle>Eigene Einschätzung vor KI-Anzeige</CardTitle><CardDescription>{result.metrics.initial_correct} von {result.metrics.initial_total} richtig · {rate(result.metrics.initial_correct,result.metrics.initial_total)}</CardDescription></CardHeader></Card>}<Card><CardHeader><CardTitle>Menschliche Accuracy nach Referenzklasse</CardTitle></CardHeader><CardContent><Table><TableHeader><TableRow><TableHead>Klasse</TableHead><TableHead>Anzahl</TableHead><TableHead>Richtig</TableHead><TableHead>Falsch</TableHead><TableHead>Accuracy</TableHead></TableRow></TableHeader><TableBody>{result.metrics.classes.map(row=><TableRow key={row.code}><TableCell>{row.code}</TableCell><TableCell>{row.n}</TableCell><TableCell>{row.correct}</TableCell><TableCell>{row.n-row.correct}</TableCell><TableCell>{rate(row.correct,row.n)}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card></>}
 <Card><CardHeader><CardTitle>Gespeicherte Entscheidungen</CardTitle><CardDescription>Abgeschlossene Prüfungen sind schreibgeschützt.</CardDescription></CardHeader><CardContent><Table><TableHeader><TableRow><TableHead>Unternehmen</TableHead><TableHead>Referenz</TableHead><TableHead>KI</TableHead><TableHead>Mensch</TableHead><TableHead>Ergebnis</TableHead><TableHead>Sicherheit</TableHead><TableHead>Kommentar</TableHead></TableRow></TableHeader><TableBody>{result.items.map(item=><TableRow key={item.position}><TableCell className="py-4">{item.name}</TableCell><TableCell>{item.reference}</TableCell><TableCell>{item.ai}</TableCell><TableCell>{item.final_code}</TableCell><TableCell><Badge variant={item.final_code===item.reference?'secondary':'destructive'}>{item.final_code===item.reference?'Richtig':'Falsch'}</Badge></TableCell><TableCell>{item.certainty}/5</TableCell><TableCell className="max-w-sm whitespace-normal">{item.comment||'–'}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card></>}
 </div>
}
