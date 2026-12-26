// Runs on the audio thread; its own file because the page runs scripts only from its own files (1.3.13).
class SondraShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }]
  }
  constructor() {
    super()
    this.size = 32768
    this.lines = []
    this.write = 0
    this.phase = 0
    this.grain = Math.round(sampleRate * 0.07)
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0] || []
    const output = outputs[0]
    const ratio = parameters.ratio[0]
    const size = this.size
    const grain = this.grain
    while (this.lines.length < output.length) this.lines.push(new Float32Array(size))
    const frames = output[0].length
    const step = (1 - ratio) / grain
    for (let i = 0; i < frames; i += 1) {
      const w = this.write
      for (let c = 0; c < output.length; c += 1) {
        const src = input[c] || input[0]
        this.lines[c][w] = src ? src[i] : 0
      }
      if (ratio === 1) {
        for (let c = 0; c < output.length; c += 1) output[c][i] = this.lines[c][w]
      } else {
        const pa = this.phase
        const pb = (pa + 0.5) % 1
        const ga = Math.sin(Math.PI * pa) ** 2
        const gb = Math.sin(Math.PI * pb) ** 2
        const da = pa * grain + 1
        const db = pb * grain + 1
        for (let c = 0; c < output.length; c += 1) {
          const line = this.lines[c]
          output[c][i] = ga * this.read(line, w - da) + gb * this.read(line, w - db)
        }
        this.phase = (((pa + step) % 1) + 1) % 1
      }
      this.write = (w + 1) % size
    }
    return true
  }
  read(line, at) {
    const size = this.size
    const base = Math.floor(at)
    const frac = at - base
    const i0 = ((base % size) + size) % size
    const i1 = (i0 + 1) % size
    return line[i0] + (line[i1] - line[i0]) * frac
  }
}
registerProcessor('sondra-shifter', SondraShifter)
