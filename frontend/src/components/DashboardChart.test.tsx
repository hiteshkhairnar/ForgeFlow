
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import DashboardChart from './DashboardChart'

vi.mock('recharts', () => ({
  ResponsiveContainer: ({
    children,
    width,
    height,
  }: {
    children?: ReactNode
    width: string
    height: string | number
  }) => (
    <div
      data-testid="responsive-container"
      data-width={width}
      data-height={height}
    >
      {children}
    </div>
  ),

  AreaChart: ({
    children,
    data,
    margin,
  }: {
    children?: ReactNode
    data: { name: string; value: number }[]
    margin: Record<string, number>
  }) => (
    <svg
      data-testid="area-chart"
      data-point-count={data.length}
      data-points={JSON.stringify(data)}
      data-margin={JSON.stringify(margin)}
    >
      {children}
    </svg>
  ),

  CartesianGrid: (props: {
    stroke: string
    strokeDasharray: string
    vertical: boolean
  }) => (
    <div
      data-testid="chart-grid"
      data-stroke={props.stroke}
      data-dasharray={props.strokeDasharray}
      data-vertical={String(props.vertical)}
    />
  ),

  XAxis: (props: {
    dataKey: string
    axisLine: boolean
    tickLine: boolean
  }) => (
    <div
      data-testid="chart-x-axis"
      data-key={props.dataKey}
      data-axis-line={String(props.axisLine)}
      data-tick-line={String(props.tickLine)}
    />
  ),

  YAxis: (props: {
    allowDecimals: boolean
    axisLine: boolean
    tickLine: boolean
  }) => (
    <div
      data-testid="chart-y-axis"
      data-decimals={String(props.allowDecimals)}
      data-axis-line={String(props.axisLine)}
      data-tick-line={String(props.tickLine)}
    />
  ),

  Tooltip: (props: {
    contentStyle: Record<string, string | number>
  }) => (
    <div
      data-testid="chart-tooltip"
      data-style={JSON.stringify(props.contentStyle)}
    />
  ),

  Area: (props: {
    type: string
    dataKey: string
    stroke: string
    strokeWidth: number
    fill: string
  }) => (
    <div
      data-testid="chart-area"
      data-type={props.type}
      data-key={props.dataKey}
      data-stroke={props.stroke}
      data-stroke-width={String(props.strokeWidth)}
      data-fill={props.fill}
    />
  ),
}))

const sampleData = [
  { name: 'Dec 1', value: 12 },
  { name: 'Dec 2', value: 18 },
  { name: 'Dec 3', value: 9 },
]

describe('DashboardChart', () => {
  it('renders inside a responsive container', () => {
    render(<DashboardChart data={sampleData} />)

    expect(screen.getByTestId('responsive-container')).toHaveAttribute(
      'data-width',
      '100%',
    )
    expect(screen.getByTestId('responsive-container')).toHaveAttribute(
      'data-height',
      '100%',
    )
  })

  it('passes all execution data to the area chart', () => {
    render(<DashboardChart data={sampleData} />)

    const chart = screen.getByTestId('area-chart')

    expect(chart).toHaveAttribute('data-point-count', '3')
    expect(chart).toHaveAttribute(
      'data-points',
      JSON.stringify(sampleData),
    )
  })

  it('configures the chart margins', () => {
    render(<DashboardChart data={sampleData} />)

    expect(screen.getByTestId('area-chart')).toHaveAttribute(
      'data-margin',
      JSON.stringify({
        top: 12,
        right: 8,
        left: -20,
        bottom: 0,
      }),
    )
  })

  it('renders the Cartesian grid with the expected styling', () => {
    render(<DashboardChart data={sampleData} />)

    const grid = screen.getByTestId('chart-grid')

    expect(grid).toHaveAttribute('data-stroke', '#252c3a')
    expect(grid).toHaveAttribute('data-dasharray', '4 5')
    expect(grid).toHaveAttribute('data-vertical', 'false')
  })

  it('configures the horizontal axis to use execution labels', () => {
    render(<DashboardChart data={sampleData} />)

    const axis = screen.getByTestId('chart-x-axis')

    expect(axis).toHaveAttribute('data-key', 'name')
    expect(axis).toHaveAttribute('data-axis-line', 'false')
    expect(axis).toHaveAttribute('data-tick-line', 'false')
  })

  it('configures the vertical axis for whole-number values', () => {
    render(<DashboardChart data={sampleData} />)

    const axis = screen.getByTestId('chart-y-axis')

    expect(axis).toHaveAttribute('data-decimals', 'false')
    expect(axis).toHaveAttribute('data-axis-line', 'false')
    expect(axis).toHaveAttribute('data-tick-line', 'false')
  })

  it('renders the tooltip with its visual styling', () => {
    render(<DashboardChart data={sampleData} />)

    const tooltip = screen.getByTestId('chart-tooltip')
    const style = JSON.parse(
      tooltip.getAttribute('data-style') ?? '{}',
    )

    expect(style).toMatchObject({
      background: '#151c29',
      border: '1px solid #30394a',
      borderRadius: 8,
      color: '#f4f6fb',
    })
  })

  it('renders the execution area with the expected configuration', () => {
    render(<DashboardChart data={sampleData} />)

    const area = screen.getByTestId('chart-area')

    expect(area).toHaveAttribute('data-type', 'monotone')
    expect(area).toHaveAttribute('data-key', 'value')
    expect(area).toHaveAttribute('data-stroke', '#818cf8')
    expect(area).toHaveAttribute('data-stroke-width', '2.5')
    expect(area).toHaveAttribute(
      'data-fill',
      'url(#jobGradient)',
    )
  })

  it('supports an empty execution data set', () => {
    render(<DashboardChart data={[]} />)

    expect(screen.getByTestId('area-chart')).toHaveAttribute(
      'data-point-count',
      '0',
    )
  })
})
