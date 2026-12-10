import test from 'node:test'
import assert from 'node:assert/strict'
import { coverState } from '../public/audiobookshelf/dopame-cover-state.js'
const base='http://acde.local/audiobookshelf/item/books'
const image={src:'/audiobookshelf/api/items/book/cover?ts=1',complete:true,naturalWidth:300,naturalHeight:300}
test('only decoded same-origin book art has a loaded label',()=>{
 assert.match(coverState(image,base),/loaded \(300 × 300 pixels\)/)
 assert.match(coverState({...image,complete:false},base),/loading/)
 assert.match(coverState({...image,naturalWidth:0},base),/unavailable/)
 assert.equal(coverState({...image,src:'/logo.png'},base),null)
 assert.equal(coverState({...image,src:'https://example.test/api/items/book/cover'},base),null)
})
