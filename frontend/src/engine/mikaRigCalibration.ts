/**
 * Measured normalized rig landmarks for assets/mika-reference.jpg (736 x 1226).
 * Every coordinate is expressed as a fraction of the reference image width/height
 * so overlays and transform pivots remain pixel-aligned at any Android resolution.
 */
export const MIKA_RIG = {
  referenceWidth: 736,
  referenceHeight: 1226,
  backgroundRgb: { r: 234, g: 227, b: 219 },
  skinHex: '#fce8dd',
  skinShadowHex: '#f1cfc2',
  hairHex: '#654e56',
  lashHex: '#33252c',
  mouthInnerHex: '#e79e96',
  mouthDeepHex: '#b9696b',
  blushHex: '#ff8da6',
  irisPurpleHex: '#8d5ce6',

  // Anatomical pivot anchors (normalized 0..1)
  hipsAnchor: { x: 0.50, y: 0.62 },
  neckPivot: { x: 0.452, y: 0.242 },
  torsoCenter: { x: 0.50, y: 0.38 },

  // Calibrated facial feature centers & radii (normalized to 736x1226)
  leftEye: {
    cx: 0.432,
    cy: 0.156,
    rx: 0.025,
    ry: 0.014,
    tiltRad: -0.09
  },
  rightEye: {
    cx: 0.540,
    cy: 0.165,
    rx: 0.021,
    ry: 0.014,
    tiltRad: 0.07
  },
  leftBrow: {
    cx: 0.432,
    cy: 0.125,
    halfW: 0.036
  },
  rightBrow: {
    cx: 0.542,
    cy: 0.135,
    halfW: 0.028
  },
  mouth: {
    cx: 0.4785,
    cy: 0.2075,
    rx: 0.021,
    ry: 0.0105
  },
  leftCheek: {
    cx: 0.422,
    cy: 0.180,
    rx: 0.036,
    ry: 0.015
  },
  rightCheek: {
    cx: 0.542,
    cy: 0.188,
    rx: 0.032,
    ry: 0.014
  },
  // Calibrated full-arm polygons & shoulder pivots for mika-relaxed.jpg (normalized 0..1)
  leftHand: {
    pivot: { x: 0.305, y: 0.330 },
    polygon: [
      [0.268, 0.305],
      [0.340, 0.320],
      [0.388, 0.442],
      [0.382, 0.492],
      [0.348, 0.562],
      [0.302, 0.626],
      [0.282, 0.666],
      [0.284, 0.736],
      [0.165, 0.736],
      [0.165, 0.305]
    ],
    erasePolygon: [
      [0.165, 0.315],
      [0.278, 0.325],
      [0.345, 0.470],
      [0.335, 0.515],
      [0.295, 0.605],
      [0.275, 0.665],
      [0.280, 0.736],
      [0.165, 0.736]
    ]
  },
  rightHand: {
    pivot: { x: 0.655, y: 0.355 },
    polygon: [
      [0.630, 0.330],
      [0.760, 0.330],
      [0.855, 0.725],
      [0.742, 0.725],
      [0.738, 0.652],
      [0.710, 0.585],
      [0.668, 0.495],
      [0.642, 0.420]
    ],
    erasePolygon: [
      [0.672, 0.385],
      [0.760, 0.350],
      [0.855, 0.725],
      [0.746, 0.725],
      [0.742, 0.652],
      [0.714, 0.585],
      [0.676, 0.488]
    ]
  }
} as const;
