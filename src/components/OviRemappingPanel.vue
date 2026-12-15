<script setup>
import { reactive, ref, computed, watch } from 'vue'
import { rp } from '../utils'

const props = defineProps({
  inspections: { type: Array, default: () => [] },
  records: { type: Array, default: () => [] }
})

const emit = defineEmits(['save'])

const MAX_RENCANA = 5
const activeTab = ref('remapping')

function getTodayStr() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function normalizePlate(val) {
  return String(val || '').replace(/\s+/g, '').toUpperCase().trim()
}

function parseAmount(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0
  if (!val) return 0
  const cleaned = String(val).replace(/[^\d-]/g, '')
  return Number(cleaned || 0)
}

function computeTargetFollowUpDate(tglInput, skalaPrioritas) {
  const base = tglInput ? new Date(`${tglInput}T00:00:00`) : new Date()
  if (Number.isNaN(base.getTime())) return ''

  // P1 (1-2 Bulan) -> +2 bulan, P2 (3-5 Bulan) -> +4 bulan, P3 (6-8 Bulan) -> +7 bulan
  let monthsToAdd = 2
  if (skalaPrioritas === 'P3') monthsToAdd = 7
  else if (skalaPrioritas === 'P2') monthsToAdd = 4
  else monthsToAdd = 2

  const target = new Date(base.getFullYear(), base.getMonth() + monthsToAdd, base.getDate())
  const y = target.getFullYear()
  const m = String(target.getMonth() + 1).padStart(2, '0')
  const d = String(target.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function extractRencanaArray(ir) {
  if (!ir) return ['']
  if (Array.isArray(ir.rencana_list) && ir.rencana_list.length > 0) {
    return ir.rencana_list
      .map((r) => String(r || '').trim())
      .filter(Boolean)
      .slice(0, MAX_RENCANA)
  }
  const raw = ir.rencana || ir.rencana_kegiatan || ''
  if (!raw) return ['']
  const parts = String(raw)
    .split(/\s*\|\s*|\s*;\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_RENCANA)
  return parts.length ? parts : ['']
}

const form = reactive({
  noPolisi: '',
  tglInput: getTodayStr(),
  customer: '',
  jasa: '',
  nominal: 0,
  skalaPrioritas: 'P1',
  rencanaPriorities: [
    { rencana: '', skalaPrioritas: 'P1' }
  ]
})

const matchedIr = computed(() => {
  const plate = normalizePlate(form.noPolisi)
  if (!plate) return null
  return (
    props.inspections.find((item) => normalizePlate(item?.polisi ?? item?.no_polisi) === plate) ||
    null
  )
})

const irItems = computed(() => {
  const ir = matchedIr.value
  if (!ir) return []
  return Array.isArray(ir.items) ? ir.items : []
})

function buildRencanaPriorityRows(plans, defaultScale = 'P1') {
  const list = Array.isArray(plans) && plans.length ? plans.slice(0, MAX_RENCANA) : ['']
  return list.map((rencanaText, idx) => ({
    rencana: rencanaText,
    skalaPrioritas: idx === 0 ? defaultScale : 'P1'
  }))
}

watch(
  matchedIr,
  (ir) => {
    if (!ir) return
    form.customer = ir.nama || ir.customer || ''
    const plans = extractRencanaArray(ir)
    form.rencanaPriorities = buildRencanaPriorityRows(plans, form.skalaPrioritas)
    form.skalaPrioritas = form.rencanaPriorities[0]?.skalaPrioritas || 'P1'

    if (Array.isArray(ir.items) && ir.items.length > 0) {
      const first = ir.items[0]
      form.jasa = first.jasa || first.nama || ''
      form.nominal = parseAmount(first.harga) * (Number(first.qty) || 1)
    }
  },
  { immediate: true }
)

watch(
  () => form.skalaPrioritas,
  (newScale) => {
    if (form.rencanaPriorities.length > 0 && form.rencanaPriorities[0].skalaPrioritas !== newScale) {
      form.rencanaPriorities[0].skalaPrioritas = newScale
    }
  }
)

function addRencanaPriorityRow() {
  if (form.rencanaPriorities.length >= MAX_RENCANA) return
  form.rencanaPriorities.push({ rencana: '', skalaPrioritas: 'P1' })
}

function removeRencanaPriorityRow(index) {
  if (form.rencanaPriorities.length <= 1) return
  form.rencanaPriorities.splice(index, 1)
  if (index === 0) {
    form.skalaPrioritas = form.rencanaPriorities[0]?.skalaPrioritas || 'P1'
  }
}

function selectIrService(item) {
  if (!item) return
  form.jasa = item.jasa || item.nama || ''
  form.nominal = parseAmount(item.harga) * (Number(item.qty) || 1)
}

const targetFollowUpDate = computed(() => {
  const primaryScale = form.rencanaPriorities[0]?.skalaPrioritas || form.skalaPrioritas
  return computeTargetFollowUpDate(form.tglInput, primaryScale)
})

const summaryCounts = computed(() => {
  const list = Array.isArray(props.records) ? props.records : []
  const p1 = list.filter((r) => r.skalaPrioritas === 'P1' || r.skala_prioritas === 'P1').length
  const p2 = list.filter((r) => r.skalaPrioritas === 'P2' || r.skala_prioritas === 'P2').length
  const p3 = list.filter((r) => r.skalaPrioritas === 'P3' || r.skala_prioritas === 'P3').length
  return { total: list.length, p1, p2, p3 }
})

function handleSubmit() {
  const cleanedRows = form.rencanaPriorities
    .slice(0, MAX_RENCANA)
    .map((item) => ({
      rencana: String(item.rencana || '').trim(),
      skala_prioritas: item.skalaPrioritas || 'P1',
      target_follow_up: computeTargetFollowUpDate(form.tglInput, item.skalaPrioritas || 'P1')
    }))
    .filter((item) => item.rencana !== '')

  if (!form.noPolisi.trim() || !form.customer.trim() || !cleanedRows.length || !form.jasa.trim()) {
    return
  }

  const joinedRencana = cleanedRows.map((r) => r.rencana).join(' | ')
  const primaryRow = cleanedRows[0]

  const payload = {
    no_polisi: normalizePlate(form.noPolisi),
    tgl_input: form.tglInput,
    customer: form.customer.trim(),
    rencana_kegiatan: joinedRencana,
    rencana_priorities: cleanedRows,
    jasa: form.jasa.trim(),
    nominal: parseAmount(form.nominal),
    skala_prioritas: primaryRow.skala_prioritas,
    target_follow_up: primaryRow.target_follow_up,
    ir_id: matchedIr.value?.id || null
  }

  emit('save', payload)
}
</script>

<template>
  <div class="p-4 md:p-6 space-y-5 bg-slate-50/60 min-h-full">
    <div class="flex items-center justify-between gap-3">
      <h1 class="text-base font-extrabold text-slate-900 tracking-tight">OVI Remapping Prioritas</h1>
      <div class="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
        <button
          type="button"
          @click="activeTab = 'remapping'"
          :class="activeTab === 'remapping' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
          class="px-3 py-1 rounded-lg transition cursor-pointer"
        >
          Remapping
        </button>
        <button
          type="button"
          @click="activeTab = 'rekap'"
          :class="activeTab === 'rekap' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
          class="px-3 py-1 rounded-lg transition cursor-pointer"
        >
          Rekap ({{ summaryCounts.total }})
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="bg-white rounded-2xl border border-slate-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-slate-500 uppercase tracking-wider">TOTAL</p>
        <p class="text-base font-extrabold text-slate-900 mt-0.5">{{ summaryCounts.total }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-rose-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-rose-500 uppercase tracking-wider">P1 (1–2B)</p>
        <p class="text-base font-extrabold text-rose-600 mt-0.5">{{ summaryCounts.p1 }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-amber-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-amber-600 uppercase tracking-wider">P2 (3–5B)</p>
        <p class="text-base font-extrabold text-amber-600 mt-0.5">{{ summaryCounts.p2 }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-sky-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-sky-600 uppercase tracking-wider">P3 (6–8B)</p>
        <p class="text-base font-extrabold text-sky-600 mt-0.5">{{ summaryCounts.p3 }}</p>
      </div>
    </div>

    <form v-if="activeTab === 'remapping'" @submit.prevent="handleSubmit" class="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">NO. POLISI (CARI IR) <span class="text-rose-600">*</span></label>
          <input
            v-model="form.noPolisi"
            required
            placeholder="KETIK A1224XG"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 uppercase placeholder-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">TGL INPUT <span class="text-rose-600">*</span></label>
          <input
            type="date"
            v-model="form.tglInput"
            :max="getTodayStr()"
            required
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">CUSTOMER <span class="text-rose-600">*</span></label>
          <input
            v-model="form.customer"
            required
            placeholder="Otomatis dari IR"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div class="md:col-span-2 space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
            JASA (URUTAN IR) <span class="text-rose-600">*</span>
          </label>
          <input
            v-model="form.jasa"
            required
            placeholder="Otomatis sesuai urutan Jasa pada IR"
            class="w-full bg-white border-2 border-slate-900 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none"
          />
          <div v-if="irItems.length > 1" class="flex flex-wrap gap-1.5 pt-1">
            <button
              v-for="(it, idx) in irItems"
              :key="idx"
              type="button"
              @click="selectIrService(it)"
              class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-[11px] font-semibold text-slate-700 hover:text-blue-700 border border-slate-200 transition cursor-pointer"
            >
              {{ idx + 1 }}. {{ it.jasa || it.nama }}
            </button>
          </div>
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">NOMINAL <span class="text-rose-600">*</span></label>
          <input
            type="number"
            min="0"
            v-model.number="form.nominal"
            required
            placeholder="Rp 0"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
          />
          <p class="text-[10px] font-bold text-blue-600">{{ rp(form.nominal) }}</p>
        </div>
      </div>

      <!-- RENCANA KEGIATAN BERDAMPINGAN LANGSUNG DENGAN SKALA PRIORITAS (MENYESUAIKAN JUMLAH RENCANA KEGIATAN PADA FORM INPUT) -->
      <div class="space-y-2.5 pt-1">
        <div class="flex items-center justify-between">
          <span class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
            RENCANA KEGIATAN & SKALA PRIORITAS ({{ form.rencanaPriorities.length }} / {{ MAX_RENCANA }})
          </span>
          <button
            v-if="form.rencanaPriorities.length < MAX_RENCANA"
            type="button"
            @click="addRencanaPriorityRow"
            class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border border-slate-200 transition cursor-pointer"
          >
            + Tambah Rencana
          </button>
        </div>

        <div
          v-for="(rowItem, idx) in form.rencanaPriorities"
          :key="idx"
          class="grid grid-cols-1 md:grid-cols-12 gap-3 items-start bg-slate-50/70 p-3 rounded-2xl border border-slate-200/80"
        >
          <div class="md:col-span-7 space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
              RENCANA KEGIATAN #{{ idx + 1 }} <span class="text-rose-600">*</span>
            </label>
            <input
              v-model="rowItem.rencana"
              required
              placeholder="Otomatis dari Rencana Kegiatan IR / isi rencana kegiatan"
              class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div class="md:col-span-4 space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
              SKALA PRIORITAS
            </label>
            <select
              v-model="rowItem.skalaPrioritas"
              @change="idx === 0 ? (form.skalaPrioritas = rowItem.skalaPrioritas) : null"
              class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
            >
              <option value="P1">Prioritas 1 (1–2 Bulan)</option>
              <option value="P2">Prioritas 2 (3–5 Bulan)</option>
              <option value="P3">Prioritas 3 (6–8 Bulan)</option>
            </select>
            <p class="text-[10px] font-semibold text-slate-500">
              Target Follow-Up: <span class="font-bold text-slate-800">{{ computeTargetFollowUpDate(form.tglInput, rowItem.skalaPrioritas) }}</span>
            </p>
          </div>

          <div class="md:col-span-1 flex md:justify-end pt-0 md:pt-5">
            <button
              v-if="form.rencanaPriorities.length > 1"
              type="button"
              @click="removeRencanaPriorityRow(idx)"
              class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer"
              title="Hapus baris rencana"
            >
              ×
            </button>
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between pt-2">
        <p class="text-xs font-semibold text-slate-700">
          Target: <span class="font-bold text-slate-900">{{ targetFollowUpDate || '-' }}</span>
        </p>
        <button
          type="submit"
          class="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition shadow-xs cursor-pointer"
        >
          Simpan
        </button>
      </div>
    </form>

    <div v-else class="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-3">
      <h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">Daftar Follow-Up OVI</h2>
      <div v-if="!records.length" class="text-xs text-slate-400 py-8 text-center">Belum ada data remapping tersimpan.</div>
      <div v-else class="divide-y divide-slate-100 text-xs">
        <div v-for="(rec, idx) in records" :key="idx" class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p class="font-bold text-slate-900">{{ rec.no_polisi }} — {{ rec.customer }}</p>
            <p class="text-slate-600">Rencana: <span class="font-semibold">{{ rec.rencana_kegiatan }}</span> • Jasa: {{ rec.jasa }}</p>
          </div>
          <div class="text-left sm:text-right">
            <span class="font-bold text-blue-600 block">{{ rp(rec.nominal) }}</span>
            <span class="text-[11px] text-slate-500">{{ rec.skala_prioritas }} • Target: {{ rec.target_follow_up }}</span>
          </div>
        </div>
      </div>
    </div>

    <footer class="pt-2 text-center text-[11px] text-slate-400">
      @2026 Fathin Fikry dev. All rights reserved.
    </footer>
  </div>
</template>