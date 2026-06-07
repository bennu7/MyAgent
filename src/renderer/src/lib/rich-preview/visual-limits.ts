export const VISUAL_LIMITS = {
  maxSourceSize: 256 * 1024, // 256 KB
  maxTitleLength: 160,
  maxDescriptionLength: 1000,
  maxLabels: 2000,
  maxDatasets: 20,
  maxTotalDataPoints: 20000,
  maxLabelLength: 120,
  maxDatasetLabelLength: 120,

  // Specific warnings & hard caps per chart type
  doughnut: {
    maxSlices: 50,
    warningSlices: 20
  },
  pie: {
    maxSlices: 50,
    warningSlices: 20
  },
  bar: {
    maxBars: 2000,
    warningBars: 200
  },
  line: {
    maxPoints: 20000,
    warningPoints: 1000
  },
  polarArea: {
    maxSegments: 100,
    warningSegments: 30
  },
  radar: {
    maxAxes: 100,
    maxDatasets: 20,
    warningAxes: 20
  }
} as const
