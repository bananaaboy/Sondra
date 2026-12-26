// Runs on the audio thread; its own file because the page runs scripts only from its own files (1.3.13).
class SondraTap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) this.port.postMessage(channel.slice(0))
    return true
  }
}
registerProcessor('sondra-tap', SondraTap)
