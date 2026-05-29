import * as THREE from 'three';

export class DragForceSystem {
  constructor(scene, camera, renderer, raycaster, app) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.raycaster = raycaster;
    this.app = app; // For getting objects, controls, modes

    this.isDragging = false;
    this.dragStartObj = null;
    this.dragStartPoint = new THREE.Vector3();
    this.dragPlane = new THREE.Plane();
    this.arrowHelper = null;
    
    this.forceMultiplier = 2.0;

    this._initEvents();
  }

  _initEvents() {
    const dom = this.renderer.domElement;
    
    // We bind these to document to catch moves outside canvas
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);

    dom.addEventListener('pointerdown', this.onPointerDown);
    document.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerup', this.onPointerUp);
  }

  onPointerDown(e) {
    if (e.button !== 0 || e.target.closest('#ui-panel') || e.target.closest('#record-controls') || e.target.closest('.bottom-transport')) return;
    
    const mouse = new THREE.Vector2(
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1
    );

    this.raycaster.setFromCamera(mouse, this.camera);
    const meshes = this.app.getSpawnedObjects().map(o => o.mesh);
    const intersects = this.raycaster.intersectObjects(meshes);

    if (intersects.length > 0) {
      // Start drag interaction
      this.isDragging = true;
      this.dragStartObj = intersects[0].object.userData;
      this.dragStartPoint.copy(intersects[0].point);
      
      // Create a plane passing through the intersect point, facing the camera
      const normal = new THREE.Vector3().copy(this.camera.position).sub(this.dragStartPoint).normalize();
      this.dragPlane.setFromNormalAndCoplanarPoint(normal, this.dragStartPoint);

      // Disable orbit controls
      this.app.controls.enabled = false;
      this.app.selectObject(this.dragStartObj); // Select it visually

      // Create arrow
      if (!this.arrowHelper) {
        this.arrowHelper = new THREE.ArrowHelper(new THREE.Vector3(1,0,0), this.dragStartPoint, 1, 0xff0000, 0.4, 0.2);
        this.scene.add(this.arrowHelper);
      }
      this.arrowHelper.position.copy(this.dragStartPoint);
      this.arrowHelper.setLength(0.1, 0.01, 0.01); // Avoid 0 length bug
      this.arrowHelper.visible = true;
      
      // Optional: Prevent default to avoid selection issues
      e.preventDefault();
    } else {
      // Clicked on empty space -> deselect
      this.app.deselectObject();
    }
  }

  onPointerMove(e) {
    if (!this.isDragging || !this.dragStartObj) return;

    const mouse = new THREE.Vector2(
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1
    );

    this.raycaster.setFromCamera(mouse, this.camera);
    const targetPoint = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.dragPlane, targetPoint);

    if (targetPoint) {
      const forceVec = new THREE.Vector3().subVectors(targetPoint, this.dragStartPoint);
      const dist = forceVec.length();
      
      if (dist > 0.1) {
        this.arrowHelper.setDirection(forceVec.clone().normalize());
        this.arrowHelper.setLength(dist, 0.4, 0.2);
      }
    }
  }

  onPointerUp(e) {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.app.controls.enabled = true; // Re-enable orbit controls

    if (this.arrowHelper) {
      this.arrowHelper.visible = false;
    }

    if (!this.dragStartObj) return;

    const mouse = new THREE.Vector2(
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(mouse, this.camera);
    const targetPoint = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.dragPlane, targetPoint);

    if (targetPoint) {
      const forceVec = new THREE.Vector3().subVectors(targetPoint, this.dragStartPoint);
      const dist = forceVec.length();
      
      if (dist > 0.5) {
        // Apply force
        forceVec.multiplyScalar(this.forceMultiplier * this.app.getForceStrengthMultiplier());
        const isContinuous = this.app.getForceMode() === 'continuous';
        this.app.applyForceToObject(this.dragStartObj, forceVec.x, forceVec.y, forceVec.z, isContinuous);
      }
    }
    
    this.dragStartObj = null;
  }
}
