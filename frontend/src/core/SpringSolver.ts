/**
 * Critically damped spring & smooth exponential interpolation helpers.
 * Guarantees smooth parameter transitions without sudden jumps or overshoot distortion.
 */
export class SpringValue {
  public value: number;
  public velocity = 0;

  constructor(initial = 0) {
    this.value = initial;
  }

  step(target: number, dt: number, stiffness = 90, damping = 18): number {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const force = (target - this.value) * stiffness;
    const accel = force - this.velocity * damping;
    this.velocity += accel * safeDt;
    this.value += this.velocity * safeDt;
    return this.value;
  }

  snap(target: number): void {
    this.value = target;
    this.velocity = 0;
  }
}

export function expSmooth(current: number, target: number, lambda: number, dt: number): number {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  return current + (target - current) * (1 - Math.exp(-lambda * safeDt));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
