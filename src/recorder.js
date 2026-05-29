// Screen recorder using MediaRecorder API (browser-native, no external deps)
export class ScreenRecorder {
  constructor(canvas) {
    this.canvas = canvas;
    this.recorder = null;
    this.chunks = [];
    this.recording = false;
    this.startTime = 0;
    this.timerInterval = null;
  }

  start(onTick) {
    if (this.recording) return;
    const stream = this.canvas.captureStream(30);
    this.recorder = new MediaRecorder(stream, { mimeType: 'video/webm; codecs=vp9' });
    this.chunks = [];
    this.recorder.ondataavailable = (e) => { if (e.data.size > 0) this.chunks.push(e.data); };
    this.recorder.onstop = () => this._download();
    this.recorder.start();
    this.recording = true;
    this.startTime = Date.now();
    this.timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
      const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const ss = String(elapsed % 60).padStart(2, '0');
      if (onTick) onTick(`${mm}:${ss}`);
    }, 500);
  }

  stop() {
    if (!this.recording) return;
    this.recorder.stop();
    this.recording = false;
    clearInterval(this.timerInterval);
  }

  _download() {
    const blob = new Blob(this.chunks, { type: 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `physics-sandbox-${Date.now()}.webm`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
