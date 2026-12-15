import { useCallback, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ImageLoadingBar } from '@/components/image-loading-bar'
import { cn } from '@/lib/utils'
export function ZoomableImage({src,label,language='de',fitToScreen=false}:{src:string;label:string;language?:'de'|'en';fitToScreen?:boolean}){
 const strings = language === 'de' ? {loading:'wird geladen',error:'Bild konnte nicht geladen werden.',open:'vergrößern',viewport:'Zoombare Bildansicht'} : {loading:'loading',error:'The image could not be loaded.',open:'enlarge',viewport:'Zoomable image'}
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
  {status==='loading'&&<ImageLoadingBar label={`${label} · ${strings.loading}`} />}
  {status==='error'&&<p role="status" className="mt-2 text-sm text-muted-foreground">{strings.error}</p>}
  <DialogTrigger asChild>
   <button type="button" className={cn(status==='ready'?'mt-2 block w-full cursor-zoom-in rounded-lg':'hidden',fitToScreen&&'mx-auto max-w-96')} disabled={status!=='ready'} aria-label={`${label} ${strings.open}`}>
    <img className={cn('w-full rounded-lg',fitToScreen&&'max-h-[min(24rem,60svh)] object-contain')} src={src} alt={label} onLoad={()=>setStatus('ready')} onError={()=>setStatus('error')}/>
   </button>
  </DialogTrigger>
  <DialogContent className="sm:max-w-5xl" aria-describedby={undefined}>
   <DialogTitle>{label}</DialogTitle>
   <div className="flex items-center gap-3">
    <FieldLabel htmlFor="review-image-zoom">Zoom</FieldLabel>
    <Input id="review-image-zoom" className="w-40" type="range" min="100" max="300" step="10" value={zoom} onChange={event=>setZoom(Number(event.target.value))}/>
    <output htmlFor="review-image-zoom">{zoom} %</output>
   </div>
   <div ref={attachWheelZoom} className="max-h-[70vh] min-w-0 overflow-auto rounded-md border" tabIndex={0} role="region" aria-label={strings.viewport}>
    <img className={cn('max-w-none cursor-grab select-none active:cursor-grabbing',fitToScreen&&'object-contain')} style={{width:`${zoom}%`,maxHeight:fitToScreen?`${zoom*0.6}svh`:undefined}} src={src} alt={label} draggable={false}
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

