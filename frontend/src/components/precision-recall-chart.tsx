import { useMemo } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { precisionRecall, type Item } from '@/lib/analysis'

const percent = (value: number) => `${value.toFixed(0)} %`

export function PrecisionRecallChart({ items, scope }: { items: Item[]; scope: string }) {
  const { points, scored } = useMemo(() => precisionRecall(items), [items])

  return <Card>
    <CardHeader>
      <CardTitle>Precision-Recall-Kurve · KI-Vorschlag</CardTitle>
      <CardDescription>
        {scope} · {scored} von {items.length} auswertbaren Vorschlägen mit Konfidenz.
        Precision ist der Anteil richtiger Vorschläge ab der betrachteten Konfidenzschwelle.
        Recall zeigt, welcher Anteil aller richtigen Vorschläge mit Konfidenz dabei erfasst wird.
      </CardDescription>
    </CardHeader>
    <CardContent>
      {points.length ? (
        <div className="h-72" role="img" aria-label="Precision-Recall-Kurve für korrekte KI-Vorschläge">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 10, right: 20, bottom: 24, left: 18 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="recall" type="number" domain={[0, 100]} tickFormatter={percent} label={{ value: 'Recall', position: 'insideBottom', offset: -12 }} />
              <YAxis type="number" domain={[0, 100]} tickFormatter={percent} label={{ value: 'Precision', angle: -90, position: 'insideLeft' }} />
              <Tooltip labelFormatter={value => `Recall ${Number(value).toFixed(1)} %`} formatter={value => `${Number(value).toFixed(1)} %`} />
              <Line dataKey="precision" name="Precision" type="stepBefore" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="text-sm text-muted-foreground">Keine korrekten KI-Vorschläge mit numerischer Konfidenz vorhanden.</p>}
    </CardContent>
  </Card>
}