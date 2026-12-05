<template>
  <section class="mt-5 rounded-md border border-white/15 p-4" aria-labelledby="dopame-book-tools">
    <h2 id="dopame-book-tools" class="text-lg font-semibold">
      <button type="button" :aria-expanded="opened" aria-controls="dopame-book-tools-panel" class="tool-button" @click="opened = !opened">Book tools</button>
    </h2>
    <div v-if="opened" id="dopame-book-tools-panel" class="space-y-5 pt-3">
      <section aria-labelledby="dopame-audio-check" class="space-y-2">
        <h3 id="dopame-audio-check" class="font-semibold">Audio checks</h3>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="tool-button" :disabled="!!work" @click="run('integrity')">Check audio integrity</button>
          <button type="button" class="tool-button" :disabled="!!work" @click="run('duplicates')">Find identical audio</button>
          <button v-if="work && work !== 'restore'" type="button" class="tool-button" @click="cancel()">Cancel check</button>
        </div>
        <ul v-if="integrity" aria-label="Audio integrity results">
          <li v-for="(track, index) in integrity.tracks" :key="index">{{ track.name }} · {{ trackStatus[track.status] }}</li>
        </ul>
        <div v-if="duplicates">
          <p v-if="!duplicates.matches.length">No identical audio found in this library.</p>
          <ul v-else aria-label="Books with identical audio">
            <li v-for="book in duplicates.matches" :key="book.id"><nuxt-link :to="'/item/' + book.id" class="underline">{{ book.title }}</nuxt-link></li>
          </ul>
          <p v-if="duplicates.skipped">{{ duplicates.skipped }} candidate book(s) could not be checked.</p>
        </div>
      </section>

      <section v-if="canEdit" aria-labelledby="dopame-edit-history" class="space-y-2">
        <h3 id="dopame-edit-history" class="font-semibold">Title and author history</h3>
        <button type="button" class="tool-button" :disabled="!!work" @click="run('history')">View metadata history</button>
        <div v-if="history">
          <p>Current · {{ describe(history.current) }}</p>
          <p v-if="!history.revisions.length">No earlier title or author edits recorded.</p>
          <ol v-else aria-label="Earlier versions" class="space-y-2 pt-2">
            <li v-for="(revision, index) in history.revisions" :key="revision.id" class="space-y-1">
              <p>{{ describe(revision.metadata) }} · {{ new Date(revision.at).toLocaleString() }}</p>
              <button type="button" class="tool-button" :disabled="!!work" :aria-label="'Review version ' + (index + 1) + ' for restore'" @click="selected = revision">Review restore</button>
            </li>
          </ol>
          <div v-if="selected" class="border border-white/15 rounded-md p-3" role="group" aria-label="Confirm metadata restore">
            <p>Restore {{ describe(selected.metadata) }}?</p>
            <div class="flex gap-2 pt-2">
              <button type="button" class="tool-button" :disabled="!!work" @click="restore">Restore title and authors</button>
              <button type="button" class="tool-button" :disabled="!!work" @click="selected = null">Cancel restore</button>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="dopame-chapter-plan" class="space-y-2">
        <h3 id="dopame-chapter-plan" class="font-semibold">Chapter listening plan</h3>
        <form class="flex flex-wrap items-end gap-2" @submit.prevent="generate">
          <label class="grid gap-1">Time budget (minutes)
            <input v-model.number="minutes" type="number" required min="1" max="480" class="tool-input" />
          </label>
          <label class="grid gap-1">Planning playback speed
            <select v-model.number="rate" class="tool-input">
              <option v-for="speed in [0.75, 1, 1.25, 1.5, 1.75, 2]" :key="speed" :value="speed">{{ speed }}×</option>
            </select>
          </label>
          <button type="submit" class="tool-button">Generate listening plan</button>
        </form>
        <div v-if="plan" role="region" aria-label="Listening plan results" class="space-y-1">
          <p>{{ stamp(plan.actualSeconds) }} of listening at {{ planRate }}×. Stop at {{ stamp(plan.end) }}. {{ stamp(plan.remaining) }} remaining after this session.</p>
          <ol v-if="plan.segments.length" class="list-decimal pl-6">
            <li v-for="segment in plan.segments" :key="segment.from">{{ segment.name }} · {{ stamp(segment.from) }}–{{ stamp(segment.to) }}{{ segment.complete ? '' : ' (partial)' }}</li>
          </ol>
          <button v-if="plan.segments.length" type="button" class="tool-button" @click="$emit('play', plan.start)">Play from planned start</button>
          <p v-else>This book has already reached the end.</p>
        </div>
      </section>
      <p v-if="status" role="status">{{ status }}</p>
      <p v-if="error" role="alert" class="text-error">{{ error }}</p>
    </div>
  </section>
</template>

<script>
import { listeningPlan } from '../../utils/dopame-plan.mjs'

export default {
  props: {
    book: { type: Object, required: true },
    position: { type: Number, default: 0 },
    canEdit: Boolean
  },
  data() {
    return {
      opened: false, work: null, request: null, status: '', error: '',
      integrity: null, duplicates: null, history: null, selected: null,
      minutes: 20, rate: 1, planRate: 1, plan: null,
      trackStatus: { ok: 'Decodes successfully', unavailable: 'File unavailable', decode_error: 'Decode error', timed_out: 'Check timed out' }
    }
  },
  beforeDestroy() { this.request?.abort() },
  methods: {
    describe(entry) {
      return [entry.title || 'Untitled', entry.authors.join(', ') || 'No author'].join(' · ')
    },
    stamp(seconds) {
      const n = Math.max(0, Math.round(seconds))
      return n >= 3600
        ? Math.floor(n / 3600) + ':' + String(Math.floor(n / 60) % 60).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
        : Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
    },
    path(feature) { return '/api/dopame/items/' + encodeURIComponent(this.book.id) + '/' + feature },
    cancel() { this.request?.abort() },
    async run(feature) {
      const request = new AbortController()
      this.request = request
      this.work = feature
      this.error = ''
      this.status = feature === 'integrity' ? 'Decoding audio tracks…' : feature === 'duplicates' ? 'Comparing audio files…' : 'Loading earlier versions…'
      this[feature] = null
      this.selected = null
      try {
        const result = await this.$axios.$get(this.path(feature), { signal: request.signal })
        if (request.signal.aborted) return
        this[feature] = result
        if (feature === 'integrity') {
          const passed = result.tracks.filter((track) => track.status === 'ok').length
          this.status = result.tracks.length ? passed + ' of ' + result.tracks.length + ' tracks decoded.' : 'No audio tracks to check.'
        } else this.status = feature === 'duplicates' ? result.matches.length + ' identical book(s) found.' : result.revisions.length + ' earlier version(s).'
      } catch (error) {
        this.status = request.signal.aborted ? 'Check cancelled.' : ''
        if (!request.signal.aborted) this.error = error.response?.data?.error || 'This check could not be completed. Please retry.'
      } finally {
        this.work = null
        this.request = null
      }
    },
    async restore() {
      const selected = this.selected
      if (!selected || this.work) return
      this.work = 'restore'
      this.error = ''
      this.status = 'Restoring title and authors…'
      try {
        await this.$axios.$post(this.path('history/' + encodeURIComponent(selected.id) + '/restore'))
        this.history = await this.$axios.$get(this.path('history'))
        this.selected = null
        this.status = 'Title and authors restored.'
      } catch (error) {
        this.status = ''
        this.error = error.response?.data?.error || 'Could not restore this version.'
      } finally {
        this.work = null
      }
    },
    generate() {
      this.error = ''
      this.plan = listeningPlan(this.book.media.duration, this.book.media.chapters || [], this.position, this.minutes, this.rate)
      this.planRate = this.rate
      if (!this.plan) this.error = 'Enter a time budget between 1 and 480 minutes.'
    }
  }
}
</script>

<style scoped>
.tool-button, .tool-input { border: 1px solid #747474; border-radius: 4px; padding: 6px 10px; background: #292929; color: #fff; }
.tool-button:hover:not(:disabled) { background: #484848; }
.tool-button:disabled { opacity: .55; }
.tool-button:focus-visible, .tool-input:focus-visible { outline: 2px solid #f3ba6e; outline-offset: 2px; }
.tool-input { min-width: 7rem; }
</style>
