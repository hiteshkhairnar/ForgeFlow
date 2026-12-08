
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

interface DashboardChartProps {
  data: {
    name: string
    value: number
  }[]
}

export default function DashboardChart({
  data,
}: DashboardChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={data}
        margin={{ top: 12, right: 8, left: -20, bottom: 0 }}
      >
        <defs>
          <linearGradient
            id="jobGradient"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop
              offset="0%"
              stopColor="#818cf8"
              stopOpacity={0.3}
            />
            <stop
              offset="95%"
              stopColor="#818cf8"
              stopOpacity={0}
            />
          </linearGradient>
        </defs>

        <CartesianGrid
          stroke="#252c3a"
          strokeDasharray="4 5"
          vertical={false}
        />

        <XAxis
          dataKey="name"
          tick={{ fill: '#8490a5', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />

        <YAxis
          allowDecimals={false}
          tick={{ fill: '#8490a5', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />

        <Tooltip
          contentStyle={{
            background: '#151c29',
            border: '1px solid #30394a',
            borderRadius: 8,
            color: '#f4f6fb',
          }}
        />

        <Area
          type="monotone"
          dataKey="value"
          stroke="#818cf8"
          strokeWidth={2.5}
          fill="url(#jobGradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
