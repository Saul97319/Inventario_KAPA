import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { day, number } from '@/lib/format'
import type { Dashboard } from '@/lib/types'

// Par validado con el verificador de paletas (contraste y daltonismo).
const COLORS = { received: '#1D4ED8', issued: '#0D9488' }

export function FlowChart({ data }: { data: Dashboard }) {
  const weekly = data.granularity === 'week'
  return (
    <>
      <div className="h-64" role="img" aria-label={`Entradas y salidas por ${weekly ? 'semana' : 'día'}. Total: ${data.received.units} unidades recibidas y ${data.issued.units} entregadas. Los datos están en la tabla siguiente.`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.series} barGap={2} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="#dde3ec" />
            <XAxis dataKey="bucket" tickFormatter={day} tickLine={false} axisLine={{ stroke: '#8592a6' }} tick={{ fill: '#51607a', fontSize: 13 }} minTickGap={24} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#51607a', fontSize: 13 }} />
            <Tooltip
              cursor={{ fill: '#f5f7fa' }}
              labelFormatter={(v) => (typeof v !== 'string' ? '' : weekly ? `Semana del ${day(v)}` : day(v))}
              formatter={(v, name) => [`${number(Number(v))} unidades`, name]}
              contentStyle={{ borderRadius: 9, borderColor: '#dde3ec', color: '#142238' }}
              itemStyle={{ color: '#142238' }}
            />
            <Legend align="left" iconType="square" iconSize={11} wrapperStyle={{ left: 0 }} formatter={(v: string) => <span style={{ color: '#142238' }}>{v}</span>} />
            <Bar dataKey="received" name="Entradas" fill={COLORS.received} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
            <Bar dataKey="issued" name="Salidas" fill={COLORS.issued} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2">
        <summary className="link inline-flex min-h-11 items-center">Ver datos en tabla</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full">
            <thead><tr><th className="th">{weekly ? 'Semana del' : 'Día'}</th><th className="th">Entradas</th><th className="th">Salidas</th></tr></thead>
            <tbody>
              {data.series.filter((p) => p.received || p.issued).map((p) => (
                <tr key={p.bucket}><td className="td">{day(p.bucket)}</td><td className="td tabular-nums">{p.received}</td><td className="td tabular-nums">{p.issued}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
