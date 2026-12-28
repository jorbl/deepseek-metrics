import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

test('the plugin targets the current DSH client API', () => {
  assert.equal(manifest.engines.dsh, '^0.4.0-rc.1')
  assert.equal(manifest.peerDependencies['@deepseek-ai/schemastery'], '^3.21.0')
})
