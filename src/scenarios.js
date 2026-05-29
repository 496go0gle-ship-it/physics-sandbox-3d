export class ScenarioManager {
  constructor(app, timeline) {
    this.app = app;
    this.timeline = timeline;
    this.storageKey = 'physics-sandbox-scenarios';
    this.scenarios = this._loadFromStorage();
    this.onScenariosChange = null;
  }

  _loadFromStorage() {
    try {
      const data = localStorage.getItem(this.storageKey);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error("Failed to load scenarios", e);
      return [];
    }
  }

  _saveToStorage() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.scenarios));
      if (this.onScenariosChange) this.onScenariosChange(this.scenarios);
    } catch (e) {
      console.error("Failed to save scenarios", e);
    }
  }

  saveCurrentState(name) {
    const scenario = {
      id: 'sc_' + Date.now(),
      name: name || 'Untitled Scenario',
      createdAt: new Date().toISOString(),
      initialObjects: this.app.serializeObjects(),
      events: this.timeline.events.map(e => ({
        id: e.id, time: e.time, type: e.type, params: { ...e.params }
      })),
      settings: {
        gravity: this.app.world.gravity.y,
        fieldVisible: this.app.emSim.fieldVisible
      }
    };
    this.scenarios.push(scenario);
    this._saveToStorage();
    return scenario;
  }

  loadScenario(id) {
    const s = this.scenarios.find(s => s.id === id);
    if (!s) return false;

    this.timeline.pause();
    this.app.clearScene();
    
    // Set initial state
    this.app.setGravity(s.settings.gravity || -9.8);
    if (s.settings.fieldVisible !== undefined) {
      this.app.emSim.setFieldVisible(s.settings.fieldVisible);
      // Need to update UI toggle manually or via callback, assume app handles it via event
    }

    // Spawn initial objects
    s.initialObjects.forEach(obj => {
      this.app.spawnShape(obj.type, obj.x, obj.y, obj.z, obj.opts);
    });

    // Save this as the new initial state for resets
    this.app.saveInitialState();

    // Load events and reset timeline
    this.timeline.loadEvents(s.events || []);
    this.timeline.reset(); // Also resets objects to initial state and sets time to 0
    return true;
  }

  deleteScenario(id) {
    this.scenarios = this.scenarios.filter(s => s.id !== id);
    this._saveToStorage();
  }

  getScenarios() {
    return this.scenarios;
  }
}
