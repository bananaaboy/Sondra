/**
 * YouTube's player script, run where it can do nothing but compute.
 *
 * An address of a stream carries a value that only a function out of YouTube's own player turns into the right one. That
 * function used to run in `node:vm`, which is no wall: a rejected `import()` inside it hands out an object of Node's
 * own world, and from there everything is within reach — the server's secrets among it. QuickJS is a JavaScript engine
 * of its own, compiled to WebAssembly: no Node, no network, no files, no clock beyond its own, a memory limit and a
 * deadline. In goes the script as text, out comes JSON.
 */
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core'

let engine = null
async function quickjs() {
  engine ??= import('@jitl/quickjs-singlefile-mjs-release-sync').then((variant) => newQuickJSWASMModuleFromVariant(variant.default ?? variant))
  return engine
}

export async function runPlayerScript(code, timeoutMs = 10_000) {
  const engineNow = await quickjs()
  const text = engineNow.evalCode(`JSON.stringify((function(){${code}\n})())`, {
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + timeoutMs),
    memoryLimitBytes: 256 * 1024 * 1024,
    maxStackSizeBytes: 1024 * 1024,
  })
  return typeof text === 'string' ? JSON.parse(text) : undefined
}
