import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const K_ELECTRIC = 50;   // Scaled Coulomb constant
const K_MAGNETIC = 30;   // Scaled magnetic constant
const MIN_DIST = 1.5;    // Min distance to prevent force explosion
const MAX_FORCE = 500;   // Force clamp

export class EMSimulation {
  constructor(scene) {
    this.scene = scene;
    this.fieldArrows = [];
    this.fieldVisible = false;
  }

  /** Apply electromagnetic forces between all charged/magnetic objects */
  applyForces(objects) {
    for (let i = 0; i < objects.length; i++) {
      for (let j = i + 1; j < objects.length; j++) {
        const a = objects[i], b = objects[j];
        const dx = b.body.position.x - a.body.position.x;
        const dy = b.body.position.y - a.body.position.y;
        const dz = b.body.position.z - a.body.position.z;
        const dist = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), MIN_DIST);
        const nx = dx / dist, ny = dy / dist, nz = dz / dist;

        // Electric: Coulomb F = k * q1 * q2 / r^2
        if (a.charge && b.charge) {
          let fMag = K_ELECTRIC * a.charge * b.charge / (dist * dist);
          fMag = Math.max(-MAX_FORCE, Math.min(MAX_FORCE, fMag));
          // Positive = repulsive (same sign charges), apply along direction
          const fx = -fMag * nx, fy = -fMag * ny, fz = -fMag * nz;
          a.body.applyForce(new CANNON.Vec3(fx, fy, fz));
          b.body.applyForce(new CANNON.Vec3(-fx, -fy, -fz));
        }

        // Magnetic: simplified dipole F = k * m1 * m2 / r^3
        if (a.magnetic && b.magnetic) {
          let fMag = K_MAGNETIC * a.magnetic * b.magnetic / (dist * dist * dist);
          fMag = Math.max(-MAX_FORCE, Math.min(MAX_FORCE, fMag));
          const fx = -fMag * nx, fy = -fMag * ny, fz = -fMag * nz;
          a.body.applyForce(new CANNON.Vec3(fx, fy, fz));
          b.body.applyForce(new CANNON.Vec3(-fx, -fy, -fz));
        }
      }
    }
  }

  /** Update field visualization arrows */
  updateFieldVisuals(objects) {
    // Remove old arrows
    this.fieldArrows.forEach(a => this.scene.remove(a));
    this.fieldArrows = [];
    if (!this.fieldVisible) return;

    const dirs = [
      new THREE.Vector3(1,0,0), new THREE.Vector3(-1,0,0),
      new THREE.Vector3(0,1,0), new THREE.Vector3(0,-1,0),
      new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1),
    ];

    let count = 0;
    for (const obj of objects) {
      if (count >= 48) break;
      const hasCharge = obj.charge && Math.abs(obj.charge) > 0.1;
      const hasMag = obj.magnetic && Math.abs(obj.magnetic) > 0.1;
      if (!hasCharge && !hasMag) continue;

      const pos = new THREE.Vector3().copy(obj.body.position);
      const strength = hasCharge ? Math.abs(obj.charge) : Math.abs(obj.magnetic);
      const color = hasCharge
        ? (obj.charge > 0 ? 0xff4444 : 0x4488ff)
        : (obj.magnetic > 0 ? 0x44ff88 : 0xff8844);

      for (const d of dirs) {
        if (count >= 48) break;
        const dir = d.clone();
        if (hasCharge && obj.charge < 0) dir.negate(); // inward for negative
        const origin = pos.clone().add(d.clone().multiplyScalar(1.8));
        const arrow = new THREE.ArrowHelper(dir, origin, 0.8 + strength * 0.15, color, 0.3, 0.15);
        this.scene.add(arrow);
        this.fieldArrows.push(arrow);
        count++;
      }
    }
  }

  setFieldVisible(v) { this.fieldVisible = v; }
}
