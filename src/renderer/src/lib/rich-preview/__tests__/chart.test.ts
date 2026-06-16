import { describe, it, expect } from 'vitest'
import { validateChartSpec, sanitizeJsonString } from '../chart-schema'
import { normalizeChartSpec } from '../chart-normalizer'
import { compileChartConfig } from '../chart-compiler'

describe('Chart.js Visualizer Core Pipeline', () => {
  describe('validateChartSpec', () => {
    it('should pass valid ChartSpecV1 specifications', () => {
      const validJson = JSON.stringify({
        version: 1,
        type: 'bar',
        title: 'Sales',
        labels: ['Jan', 'Feb'],
        datasets: [
          {
            label: 'Revenues',
            data: [120, 150]
          }
        ]
      })
      const spec = validateChartSpec(validJson)
      expect(spec.version).toBe(1)
      expect(spec.type).toBe('bar')
    })

    it('should throw on prototype pollution keys', () => {
      const dangerousJson =
        '{"version":1,"type":"bar","labels":["Jan"],"datasets":[{"label":"Data","data":[10]}],"__proto__":{"polluted":true}}'
      expect(() => validateChartSpec(dangerousJson)).toThrow('Dangerous keys detected')
    })

    it('should gracefully coerce an invalid dataset color to "auto" instead of failing', () => {
      const json = JSON.stringify({
        version: 1,
        type: 'pie',
        labels: ['A', 'B', 'C'],
        datasets: [{ label: 'Share', data: [50, 30, 20], color: '#3b82f6' }]
      })
      const spec = validateChartSpec(json)
      expect(spec.datasets[0].color).toBe('auto')
    })

    it('should throw on min > max in options', () => {
      const invalidJson = JSON.stringify({
        version: 1,
        type: 'line',
        labels: ['Jan'],
        datasets: [{ label: 'Data', data: [10] }],
        options: {
          min: 100,
          max: 50
        }
      })
      expect(() => validateChartSpec(invalidJson)).toThrow(
        'Minimum value cannot be greater than maximum value'
      )
    })

    it('should throw on negative numbers in doughnut charts', () => {
      const invalidJson = JSON.stringify({
        version: 1,
        type: 'doughnut',
        labels: ['A', 'B'],
        datasets: [{ label: 'Data', data: [10, -5] }]
      })
      expect(() => validateChartSpec(invalidJson)).toThrow('Negative values are not allowed')
    })

    it('should throw when labels and datasets size mismatch for pie charts', () => {
      const invalidJson = JSON.stringify({
        version: 1,
        type: 'pie',
        labels: ['A', 'B'],
        datasets: [{ label: 'Data', data: [10] }]
      })
      expect(() => validateChartSpec(invalidJson)).toThrow('must match labels length')
    })

    describe('JSON Sanitization (Resilience)', () => {
      it('should strip comments and trailing commas correctly', () => {
        const messyJson = `{
          // This is a comment
          "version": 1,
          /* Multi-line
             comment */
          "type": "bar",
          "labels": ["A", "B"], // line comment
          "datasets": [
            {
              "label": "Data",
              "data": [10, 20],
            },
          ],
        }`
        const spec = validateChartSpec(messyJson)
        expect(spec.version).toBe(1)
        expect(spec.type).toBe('bar')
        expect(spec.labels).toEqual(['A', 'B'])
        expect(spec.datasets[0].data).toEqual([10, 20])
      })

      it('should not corrupt URLs or comments inside strings', () => {
        const jsonWithUrls = `{
          "version": 1,
          "type": "line",
          "labels": ["URL 1", "URL 2"],
          "datasets": [{
            "label": "http://example.com/api",
            "data": [10, 20]
          }],
          "description": "This text has // and /* comments */ inside strings."
        }`
        const spec = validateChartSpec(jsonWithUrls)
        expect(spec.datasets[0].label).toBe('http://example.com/api')
        expect(spec.description).toBe('This text has // and /* comments */ inside strings.')
      })
    })
  })

  describe('sanitizeJsonString', () => {
    it('should remove comments and trailing commas', () => {
      const raw = '{"a": 1, // comment\n"b": 2,\n}'
      const sanitized = sanitizeJsonString(raw)
      expect(JSON.parse(sanitized)).toEqual({ a: 1, b: 2 })
    })
  })

  describe('normalizeChartSpec', () => {
    it('should normalize horizontalBar to bar with y indexAxis', () => {
      const horizontalBarSpec = {
        version: 1 as const,
        type: 'horizontalBar' as const,
        labels: ['A', 'B'],
        datasets: [{ label: 'Dataset', data: [10, 20] }]
      }
      const normalized = normalizeChartSpec(horizontalBarSpec)
      expect(normalized.type).toBe('bar')
      expect(normalized.options.indexAxis).toBe('y')
    })

    it('should normalize area to line with fill: true', () => {
      const areaSpec = {
        version: 1 as const,
        type: 'area' as const,
        labels: ['A', 'B'],
        datasets: [{ label: 'Dataset', data: [10, 20] }]
      }
      const normalized = normalizeChartSpec(areaSpec)
      expect(normalized.type).toBe('line')
      expect(normalized.datasets[0].fill).toBe(true)
    })

    it('should systematically downsample huge datasets (> 1000 points)', () => {
      const largeLabels = Array.from({ length: 2500 }, (_, i) => `Point ${i}`)
      const largeData = Array.from({ length: 2500 }, (_, i) => i)
      const largeSpec = {
        version: 1 as const,
        type: 'line' as const,
        labels: largeLabels,
        datasets: [{ label: 'BigData', data: largeData }]
      }
      const normalized = normalizeChartSpec(largeSpec)

      // With systematic sampling, factor is ceil(2500/1000) = 3.
      // 2500 / 3 = 834 points.
      expect(normalized.labels.length).toBeLessThan(1000)
      expect(normalized.datasets[0].data.length).toBe(normalized.labels.length)
      expect(normalized.warnings.length).toBeGreaterThan(0)
      expect(normalized.warnings[0]).toContain('downsampled')
    })
  })

  describe('compileChartConfig', () => {
    it('should output a valid Chart.js config with correct values', () => {
      const spec = {
        version: 1 as const,
        type: 'bar' as const,
        labels: ['A', 'B'],
        datasets: [{ label: 'Dataset', data: [10, 20], color: 'success' as const }]
      }
      const normalized = normalizeChartSpec(spec)
      const compiled = compileChartConfig(normalized)

      expect(compiled.data.labels).toEqual(['A', 'B'])
      expect(compiled.data.datasets[0].label).toBe('Dataset')
      expect(compiled.options.responsive).toBe(true)
      expect(compiled.options.plugins.tooltip.enabled).toBe(true)
    })
  })
})
