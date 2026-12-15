// Car-to-car contact maths. Cars are approximated as oriented boxes on the
// track plane: the same four-corner footprint used by the wall probes, but
// slightly narrower so two cars can rub side-by-side without snagging.

export const CAR_COLLIDER = {
  halfWidth: 1.0,
  halfLength: 2.42,
};

const AXES = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
];

function fillBox(box, out) {
  const sin = Math.sin(box.heading || 0);
  const cos = Math.cos(box.heading || 0);
  // Heading convention matches the physics and track code: forward is
  // (sin, cos), the car's right-hand side is (cos, -sin).
  out.rightX = cos;
  out.rightZ = -sin;
  out.forwardX = sin;
  out.forwardZ = cos;
  return out;
}

const boxA = { rightX: 0, rightZ: 0, forwardX: 0, forwardZ: 0 };
const boxB = { rightX: 0, rightZ: 0, forwardX: 0, forwardZ: 0 };

// Separating-axis test between two oriented rectangles. Returns the minimum
// translation that moves `a` out of `b` (normal points from b towards a) or
// null when the boxes are apart. The result includes an approximate contact
// point for sparks and smoke.
export function obbContact(a, b, halfWidth = CAR_COLLIDER.halfWidth, halfLength = CAR_COLLIDER.halfLength) {
  fillBox(a, boxA);
  fillBox(b, boxB);

  AXES[0][0] = boxA.rightX;
  AXES[0][1] = boxA.rightZ;
  AXES[1][0] = boxA.forwardX;
  AXES[1][1] = boxA.forwardZ;
  AXES[2][0] = boxB.rightX;
  AXES[2][1] = boxB.rightZ;
  AXES[3][0] = boxB.forwardX;
  AXES[3][1] = boxB.forwardZ;

  const dx = a.x - b.x;
  const dz = a.z - b.z;
  let depth = Infinity;
  let nx = 0;
  let nz = 0;

  for (const [ax, az] of AXES) {
    const radiusA =
      Math.abs(boxA.rightX * ax + boxA.rightZ * az) * halfWidth +
      Math.abs(boxA.forwardX * ax + boxA.forwardZ * az) * halfLength;
    const radiusB =
      Math.abs(boxB.rightX * ax + boxB.rightZ * az) * halfWidth +
      Math.abs(boxB.forwardX * ax + boxB.forwardZ * az) * halfLength;
    const separation = dx * ax + dz * az;
    const overlap = radiusA + radiusB - Math.abs(separation);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const sign = separation >= 0 ? 1 : -1;
      nx = ax * sign;
      nz = az * sign;
    }
  }

  // Support points along the collision normal give a contact point that sits
  // between the two bodies rather than at their centres.
  let ax = a.x;
  let az = a.z;
  let aBest = -Infinity;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px =
        a.x + boxA.rightX * sx * halfWidth + boxA.forwardX * sz * halfLength;
      const pz =
        a.z + boxA.rightZ * sx * halfWidth + boxA.forwardZ * sz * halfLength;
      const dot = -(px - a.x) * nx - (pz - a.z) * nz;
      if (dot > aBest) {
        aBest = dot;
        ax = px;
        az = pz;
      }
    }
  }
  let bx = b.x;
  let bz = b.z;
  let bBest = -Infinity;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px =
        b.x + boxB.rightX * sx * halfWidth + boxB.forwardX * sz * halfLength;
      const pz =
        b.z + boxB.rightZ * sx * halfWidth + boxB.forwardZ * sz * halfLength;
      const dot = (px - b.x) * nx + (pz - b.z) * nz;
      if (dot > bBest) {
        bBest = dot;
        bx = px;
        bz = pz;
      }
    }
  }

  return {
    nx,
    nz,
    depth,
    cx: (ax + bx) * 0.5,
    cz: (az + bz) * 0.5,
  };
}
