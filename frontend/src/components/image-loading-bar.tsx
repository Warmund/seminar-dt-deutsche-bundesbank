export function ImageLoadingBar({ label }: { label: string }) {
  return <div role="status" className="mt-2 overflow-hidden rounded-md bg-muted">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true" className="h-2 w-full bg-primary/60 motion-safe:animate-pulse" />
  </div>
}