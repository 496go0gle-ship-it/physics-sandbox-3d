export class TimelineManager {
  constructor(app) {
    this.app = app; // Reference to main app (for calling functions like spawnShape, etc)
    this.simTime = 0;
    this.playing = false;
    this.playbackRate = 1.0;
    this.events = [];
    this.onTimeUpdate = null; // Callback for UI
    this.onEventsChange = null; // Callback for UI
  }

  play() {
    this.playing = true;
  }

  pause() {
    this.playing = false;
  }

  step() {
    this.playing = false;
    this.app.tick(1 / 60); // Advance one frame
  }

  setRate(rate) {
    this.playbackRate = rate;
  }

  reset() {
    this.pause();
    this.simTime = 0;
    this.events.forEach(e => e.fired = false);
    if (this.onTimeUpdate) this.onTimeUpdate(this.simTime);
    if (this.onEventsChange) this.onEventsChange();
    this.app.resetToInitialState();
  }

  update(dt) {
    if (!this.playing) return;
    const actualDt = dt * this.playbackRate;
    this.simTime += actualDt;

    // Check events
    for (let i = 0; i < this.events.length; i++) {
      const evt = this.events[i];
      if (!evt.fired && this.simTime >= evt.time) {
        this.fireEvent(evt);
        evt.fired = true;
        if (this.onEventsChange) this.onEventsChange(); // update UI to gray out fired events
      }
    }

    if (this.onTimeUpdate) this.onTimeUpdate(this.simTime);
    this.app.tick(actualDt); // Advance physics
  }

  addEvent(eventData) {
    const evt = {
      id: 'evt_' + Date.now() + '_' + Math.floor(Math.random()*1000),
      time: parseFloat(eventData.time) || 0,
      type: eventData.type,
      params: eventData.params || {},
      fired: false
    };
    // Ensure fired state is correct based on current simTime
    if (this.simTime >= evt.time) {
        evt.fired = true;
    }
    this.events.push(evt);
    this.events.sort((a, b) => a.time - b.time); // Keep sorted
    if (this.onEventsChange) this.onEventsChange();
  }

  removeEvent(id) {
    this.events = this.events.filter(e => e.id !== id);
    if (this.onEventsChange) this.onEventsChange();
  }

  clearEvents() {
    this.events = [];
    if (this.onEventsChange) this.onEventsChange();
  }

  loadEvents(events) {
    this.events = events.map(e => ({
      ...e,
      fired: this.simTime >= e.time
    }));
    this.events.sort((a, b) => a.time - b.time);
    if (this.onEventsChange) this.onEventsChange();
  }

  fireEvent(evt) {
    console.log(`[Timeline] Firing event ${evt.type} at t=${evt.time}`);
    const p = evt.params;
    const obj = p.targetIndex !== undefined ? this.app.getSpawnedObject(p.targetIndex) : null;

    switch (evt.type) {
      case 'spawn':
        this.app.spawnShape(p.shape, p.x, p.y, p.z, {
          mass: p.mass, restitution: p.restitution, friction: p.friction,
          charge: p.charge, magnetic: p.magnetic, color: p.color
        });
        break;
      case 'set_mass':
        if (obj) this.app.setObjectMass(obj, p.mass);
        break;
      case 'set_charge':
        if (obj) this.app.setObjectCharge(obj, p.charge);
        break;
      case 'set_magnetic':
        if (obj) this.app.setObjectMagnetic(obj, p.magnetic);
        break;
      case 'apply_force':
        if (obj) this.app.applyForceToObject(obj, p.fx, p.fy, p.fz, p.continuous);
        break;
      case 'set_gravity':
        this.app.setGravity(p.gravity);
        break;
      case 'suspend':
        if (obj) this.app.suspendObject(obj);
        break;
      case 'release':
        if (obj) this.app.releaseObject(obj);
        break;
      default:
        console.warn('Unknown event type:', evt.type);
    }
  }
}
