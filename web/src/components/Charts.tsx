import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CAT_COLOR, SEV_COLOR, pretty } from '../format';

const tip = { contentStyle: { background: '#1a1d26', border: '1px solid #2e3345', borderRadius: 10, color: '#e8eaf2', fontSize: 12 }, labelStyle: { color: '#8b90a5' }, itemStyle: { color: '#e8eaf2' } };
const tick = { fill: '#6b708a', fontSize: 11 };

export function SeverityTimeline({ data }: { data: any[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ left: -18, right: 6, top: 6 }}>
        <CartesianGrid stroke="#242836" vertical={false} />
        <XAxis dataKey="date" tick={tick} tickFormatter={(d) => d.slice(5)} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip {...tip} />
        {(['low', 'medium', 'high', 'critical'] as const).map((s) => <Area key={s} type="monotone" dataKey={s} stackId="1" stroke={SEV_COLOR[s]} fill={SEV_COLOR[s]} fillOpacity={0.55} name={pretty(s)} />)}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CategoryDonut({ data }: { data: { name: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2} stroke="none">
          {data.map((d) => <Cell key={d.name} fill={CAT_COLOR[d.name] ?? '#8b8fa3'} />)}
        </Pie>
        <Tooltip {...tip} formatter={(v: any, n: any) => [v, pretty(String(n))]} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function MiniBars({ data, dataKey, xKey = 'date', color = '#7c6af2', height = 160 }: { data: any[]; dataKey: string; xKey?: string; color?: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: -22, right: 4, top: 4 }}>
        <CartesianGrid stroke="#242836" vertical={false} />
        <XAxis dataKey={xKey} tick={tick} tickFormatter={(d) => String(d).slice(5)} axisLine={false} tickLine={false} minTickGap={28} />
        <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip {...tip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        <Bar dataKey={dataKey} fill={color} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HBars({ data, color = '#7c6af2', height = 260 }: { data: { name: string; value: number }[]; color?: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ left: 10, right: 16 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" tick={{ ...tick, fill: '#aab0c6' }} width={96} axisLine={false} tickLine={false} />
        <Tooltip {...tip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} barSize={14} />
      </BarChart>
    </ResponsiveContainer>
  );
}
