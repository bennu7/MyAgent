import { z } from 'zod'
import { VISUAL_LIMITS } from './visual-limits'

// Define Zod schema matching the ChartSpecV1 typescript type
export const chartSemanticColorSchema = z.enum([
  'accent',
  'primary',
  'success',
  'warning',
  'destructive',
  'muted',
  'auto'
])

export const chartDatasetSpecSchema = z.object({
  label: z.string().max(VISUAL_LIMITS.maxDatasetLabelLength).default('Dataset'),
  data: z.array(z.number().finite().nullable()).max(VISUAL_LIMITS.maxTotalDataPoints),
  // Lenient: an unrecognized color (e.g. a hex code or "blue") should not fail the
  // entire chart — fall back to "auto" so the categorical palette handles it.
  color: chartSemanticColorSchema.catch('auto').optional(),
  fill: z.boolean().optional(),
  tension: z.number().min(0).max(0.5).optional(),
  stack: z.string().max(50).optional()
})

export const chartOptionsSpecSchema = z.object({
  showLegend: z.boolean().optional(),
  legendPosition: z.enum(['top', 'right', 'bottom', 'left']).optional(),
  beginAtZero: z.boolean().optional(),
  stacked: z.boolean().optional(),
  showGrid: z.boolean().optional(),
  showPoints: z.boolean().optional(),
  animation: z.boolean().optional(),
  aspectRatio: z.number().min(0.5).max(4).optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  indexAxis: z.enum(['x', 'y']).optional(),
  percentage: z.boolean().optional()
})

export const chartSpecV1Schema = z
  .object({
    version: z.literal(1),
    type: z.enum(['doughnut', 'pie', 'bar', 'horizontalBar', 'line', 'area', 'polarArea', 'radar']),
    title: z.string().max(VISUAL_LIMITS.maxTitleLength).optional(),
    description: z.string().max(VISUAL_LIMITS.maxDescriptionLength).optional(),
    labels: z.array(z.string().max(VISUAL_LIMITS.maxLabelLength)).max(VISUAL_LIMITS.maxLabels),
    datasets: z.array(chartDatasetSpecSchema).max(VISUAL_LIMITS.maxDatasets),
    options: chartOptionsSpecSchema.optional()
  })
  .superRefine((spec, ctx) => {
    // 1. Validate index bounds if min and max are both provided
    if (spec.options?.min !== undefined && spec.options?.max !== undefined) {
      if (spec.options.min > spec.options.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Minimum value cannot be greater than maximum value',
          path: ['options', 'min']
        })
      }
    }

    // 2. Validate that the dataset data lengths match label lengths for categorical/radial charts
    const radialOrCategorical = ['doughnut', 'pie', 'polarArea', 'radar'].includes(spec.type)
    if (radialOrCategorical) {
      spec.datasets.forEach((dataset, idx) => {
        if (dataset.data.length !== spec.labels.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Dataset ${idx} (${dataset.label}) length (${dataset.data.length}) must match labels length (${spec.labels.length}) for radial/pie chart types`,
            path: ['datasets', idx, 'data']
          })
        }
      })
    }

    // 3. Prevent negative numbers for chart types that don't support them
    const noNegativeTypes = ['doughnut', 'pie', 'polarArea']
    if (noNegativeTypes.includes(spec.type)) {
      spec.datasets.forEach((dataset, datasetIdx) => {
        dataset.data.forEach((val, valIdx) => {
          if (val !== null && val < 0) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Negative values are not allowed for ${spec.type} charts`,
              path: ['datasets', datasetIdx, 'data', valIdx]
            })
          }
        })
      })
    }
  })

/**
 * Sanitizes a raw JSON string by removing single-line comments (//...),
 * multi-line comments (/\*...\*\/), and trailing commas before closing brackets/braces.
 * String literals (including URLs and escaped quotes) are preserved intact.
 *
 * @param jsonStr The raw JSON string to sanitize
 * @returns The sanitized JSON string
 */
export function sanitizeJsonString(jsonStr: string): string {
  // Strip comments, ignoring those inside double-quoted string literals.
  let cleaned = jsonStr.replace(
    /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g,
    (match, g1) => (g1 ? match : '')
  )
  // Strip trailing commas before closing brackets or braces.
  cleaned = cleaned.replace(/,(\s*[\]}])/g, '$1')
  return cleaned
}

/**
 * Parses and validates raw input JSON string against the ChartSpecV1 schema.
 * Throws structured errors if validation fails.
 */
export function validateChartSpec(rawJson: string): any {
  if (rawJson.length > VISUAL_LIMITS.maxSourceSize) {
    throw new Error('Chart specification is too large (max 256 KB)')
  }

  // Sanitize the raw JSON to handle comments and trailing commas emitted by LLMs.
  const sanitizedJson = sanitizeJsonString(rawJson)

  // Prototype pollution check on sanitized string
  const lowerJson = sanitizedJson.toLowerCase()
  if (
    lowerJson.includes('"__proto__"') ||
    lowerJson.includes('"constructor"') ||
    lowerJson.includes('"prototype"')
  ) {
    throw new Error('Dangerous keys detected in JSON input')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(sanitizedJson)
  } catch (err) {
    throw new Error(`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`)
  }

  const result = chartSpecV1Schema.safeParse(parsed)
  if (!result.success) {
    const errors = result.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ')
    throw new Error(`Chart specification validation failed: ${errors}`)
  }

  return result.data
}
