import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseLibrary, rememberLibrary } from '../src/quality/last-library.mjs'
test('remember only a known accessible library for this account, fall back on deletion or revoked access', () => {
  const data = new Map()
  const s = { getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k) }
  rememberLibrary('alice','second',s)
  assert.equal(chooseLibrary('alice',['first','second'],'first',s),'second')
  assert.equal(chooseLibrary('bob',['first','second'],'first',s),'first')
  assert.equal(chooseLibrary('alice',['first'],'first',s),'first')
  assert.equal(chooseLibrary('alice',['first','second'],'first',s),'first')
  rememberLibrary('alice','removed',s)
  assert.equal(chooseLibrary('alice',[],null,s),null)
  assert.equal(chooseLibrary('alice',null,'server default',s),'server default')
  assert.equal(chooseLibrary('alice',['first'],'first',{}),'first')
})
