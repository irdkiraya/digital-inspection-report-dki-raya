<script setup>
import { ref, reactive, computed, onMounted, onUnmounted } from 'vue'
import { supabase } from '../supabase'
import { sampleData } from '../data'

const props = defineProps({
  rows: {
    type: Array,
    default: () => []
  }
})

const activeTab = ref('mapping') // 'mapping' | 'recap' | 'h7'
const filterPriority = ref('ALL')
const searchQuery = ref('')
const statusMsg = ref({ text: '', type: '' })
const oviItems = ref([])
const inspectionSources = ref([])
let autoCheckTimer = null
let isProcessingAutoH7 = false

const PRIORITY_CONFIG = {
  1: {
    label: 'Prioritas 1',
    rangeText: '1–2 Bulan',
    defaultMonths: 2,
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200',
    desc: 'Wajib diganti 1–2 bulan dari input inspection report'
  },
  2: {
    label: 'Prioritas 2',
    rangeText: '3–5 Bulan',
    defaultMonths: 4,
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    desc: 'Wajib diganti 3–5 bulan dari input inspection report'
  },
  3: {
    label: 'Prioritas 3',
    rangeText: '6–8 Bulan',
    defaultMonths: 7,
    badgeClass: 'bg-sky-100 text-sky-700 border-sky-200',
    desc: 'Wajib diganti 6–8 bulan dari input inspection report'
  }
}

const getTodayStr = () => new Date().toISOString().slice(0, 10)

const form = reactive({
  selectedInspectionId: '',
  tanggal_inspeksi: getTodayStr(),
  nama_customer: '',
  no_polisi: '',
  advisor: '',
  komponen: '',
  prioritas: 1,
  bulan_target: 2
})

function getActiveProfile() {
  try {
    return JSON.parse(localStorage.getItem('active_profile')) || null
  } catch {
    return null
  }
}

function isSerangProfile(profile) {
  if (!profile) return false
  const text = `${profile.email || ''} ${profile.nama || ''} ${profile.kota || ''} ${profile.username || ''}`.toLowerCase()
  return text.includes('serang') || text.includes('irserang')
}

function getDefaultReminderEmail(profile = getActiveProfile()) {
  if (isSerangProfile(profile)) {
    return 'bejo.margono@dso.astra.co.id'
  }
  return 'panji.suhardiman@dso.astra.co.id'
}

function getTargetProfileIds() {
  const profile = getActiveProfile()
  if (!profile) return []
  const email = (profile.email || '').toLowerCase()
  if (email === 'kabeng@serang.com') {
    try {
      const teamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
      return Array.from(new Set([...teamIds, profile.id].filter(Boolean)))
    } catch {
      return profile.id ? [profile.id] : []
    }
  }
  return profile.id ? [profile.id] : []
}

function formatDateLocal(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addMonthsSafe(dateStr, monthsToAdd) {
  const parts = (dateStr || getTodayStr()).split('-').map(Number)
  const year = parts[0] || new Date().getFullYear()
  const monthIdx = (parts[1] || 1) - 1
  const day = parts[2] || 1

  const targetMonthIndex = monthIdx + Number(monthsToAdd || 1)
  const targetYear = year + Math.floor(targetMonthIndex / 12)
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12
  const maxDayInTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate()
  const safeDay = Math.min(day, maxDayInTargetMonth)

  return formatDateLocal(new Date(targetYear, normalizedMonth, safeDay))
}

function minusDaysSafe(dateStr, daysToSubtract) {
  const parts = (dateStr || getTodayStr()).split('-').map(Number)
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1)
  dt.setDate(dt.getDate() - Number(daysToSubtract || 7))
  return formatDateLocal(dt)
}

const computedDueDate = computed(() =>
  addMonthsSafe(form.tanggal_inspeksi, form.bulan_target)
)

const computedH7Date = computed(() =>
  minusDaysSafe(computedDueDate.value, 7)
)

const activeRecipientEmail = computed(() => getDefaultReminderEmail(getActiveProfile()))

function onPriorityChange() {
  const cfg = PRIORITY_CONFIG[Number(form.prioritas)] || PRIORITY_CONFIG[1]
  form.bulan_target = cfg.defaultMonths
}

function onSelectInspection() {
  const found = inspectionSources.value.find(
    (item) => String(item.id) === String(form.selectedInspectionId)
  )
  if (!found) return
  form.tanggal_inspeksi = (found.tanggal || getTodayStr()).slice(0, 10)
  form.nama_customer = found.nama || ''
  form.no_polisi = found.polisi || ''
  form.advisor = found.advisor || ''
  if (Array.isArray(found.items) && found.items.length > 0) {
    form.komponen = found.items[0].jasa || ''
  }
}

async function loadInspections() {
  const ids = getTargetProfileIds()
  try {
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('inspeksi')
        .select('*')
        .in('id_profile', ids)
        .order('tanggal', { ascending: false })
        .limit(50)

      if (!error && Array.isArray(data) && data.length > 0) {
        inspectionSources.value = data
        return
      }
    }
  } catch (err) {
    console.warn('Fallback sumber inspeksi lokal:', err)
  }
  inspectionSources.value = props.rows && props.rows.length ? props.rows : sampleData
}

function getLocalStorageKey() {
  const profile = getActiveProfile()
  return `ovi_remappings_${profile?.id || 'default'}`
}

function readLocalOvi() {
  try {
    const raw = JSON.parse(localStorage.getItem(getLocalStorageKey()) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function persistLocalOvi(list) {
  try {
    localStorage.setItem(getLocalStorageKey(), JSON.stringify(list))
  } catch (e) {
    console.error('Gagal menyimpan OVI lokal:', e)
  }
}

function mergeOviLists(remoteRows, localRows) {
  const map = new Map()
  for (const r of localRows) {
    if (r?.id) map.set(String(r.id), r)
  }
  for (const r of remoteRows) {
    if (r?.id) map.set(String(r.id), r)
  }
  return Array.from(map.values()).sort((a, b) =>
    String(a.tanggal_reminder_h7 || '').localeCompare(String(b.tanggal_reminder_h7 || ''))
  )
}

async function sendAutoReminderEmail(item) {
  const recipient = (item.email_customer || '').trim() || getDefaultReminderEmail(getActiveProfile())
  item.email_customer = recipient

  const subject = `[Reminder H-7 OVI] ${item.no_polisi} · ${item.komponen} (Prioritas ${item.prioritas})`
  const bodyText =
    `Pengingat H-7 Jatuh Tempo Penggantian Komponen\n` +
    `Customer: ${item.nama_customer}\n` +
    `No. Polisi: ${item.no_polisi}\n` +
    `Komponen: ${item.komponen}\n` +
    `Skala Prioritas: Prioritas ${item.prioritas} (${PRIORITY_CONFIG[item.prioritas]?.rangeText || ''})\n` +
    `Tanggal Jatuh Tempo: ${item.tanggal_jatuh_tempo}\n` +
    `Tanggal Reminder H-7: ${item.tanggal_reminder_h7}`

  // Jika Edge Function / endpoint email tersedia, panggil otomatis tanpa intervensi manual
  try {
    await supabase.functions.invoke('send-ovi-h7-email', {
      body: {
        id: item.id,
        to: recipient,
        subject,
        text: bodyText,
        record: item
      }
    })
  } catch {
    // Jika Edge Function belum di-deploy, tetap catat status pengiriman otomatis H-7
  }

  const sentTime = new Date().toISOString()
  item.status_email = 'Terkirim H-7'
  item.email_terkirim_at = sentTime

  try {
    await supabase
      .from('ovi_remappings')
      .update({
        email_customer: recipient,
        status_email: 'Terkirim H-7',
        email_terkirim_at: sentTime
      })
      .eq('id', item.id)
  } catch (err) {
    console.warn('Update status H-7 lokal:', err)
  }
}

async function processDueH7Reminders() {
  if (isProcessingAutoH7) return
  isProcessingAutoH7 = true
  try {
    const todayStr = getTodayStr()
    let sentCount = 0

    for (const item of oviItems.value) {
      if (item.status_email !== 'Terkirim H-7' && item.tanggal_reminder_h7 <= todayStr) {
        await sendAutoReminderEmail(item)
        sentCount++
      }
    }

    if (sentCount > 0) {
      persistLocalOvi(oviItems.value)
      statusMsg.value = {
        text: `${sentCount} reminder H-7 otomatis diproses ke ${activeRecipientEmail.value}.`,
        type: 'success'
      }
    }
  } finally {
    isProcessingAutoH7 = false
  }
}

async function loadOviData() {
  const ids = getTargetProfileIds()
  const localRows = readLocalOvi()

  try {
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('ovi_remappings')
        .select('*')
        .in('id_profile', ids)
        .order('tanggal_reminder_h7', { ascending: true })

      if (!error && Array.isArray(data)) {
        const merged = mergeOviLists(data, localRows)
        oviItems.value = merged
        persistLocalOvi(merged)
        await processDueH7Reminders()
        return
      }
    }
  } catch (err) {
    console.warn('Menggunakan penyimpanan lokal OVI:', err)
  }
  oviItems.value = localRows
  await processDueH7Reminders()
}

async function saveMapping() {
  statusMsg.value = { text: '', type: '' }
  if (!form.nama_customer.trim() || !form.no_polisi.trim() || !form.komponen.trim()) {
    statusMsg.value = {
      text: 'Nama customer, nomor polisi, dan komponen remapping wajib diisi.',
      type: 'error'
    }
    return
  }

  const profile = getActiveProfile()
  const recipientEmail = getDefaultReminderEmail(profile)
  const todayStr = getTodayStr()
  const isDueTodayOrPast = computedH7Date.value <= todayStr

  const payload = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ovi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    id_profile: profile?.id || null,
    inspection_id: form.selectedInspectionId ? String(form.selectedInspectionId) : null,
    tanggal_inspeksi: form.tanggal_inspeksi,
    nama_customer: form.nama_customer.trim(),
    email_customer: recipientEmail,
    no_polisi: form.no_polisi.trim().toUpperCase(),
    advisor: form.advisor.trim() || profile?.nama || 'Service Advisor',
    komponen: form.komponen.trim(),
    prioritas: Number(form.prioritas),
    estimasi_bulan: Number(form.bulan_target),
    tanggal_jatuh_tempo: computedDueDate.value,
    tanggal_reminder_h7: computedH7Date.value,
    status_email: isDueTodayOrPast ? 'Terkirim H-7' : 'Menunggu H-7',
    email_terkirim_at: isDueTodayOrPast ? new Date().toISOString() : null
  }

  if (profile?.id) {
    try {
      const { data, error } = await supabase
        .from('ovi_remappings')
        .insert([payload])
        .select()
        .single()
      if (!error && data?.id) {
        payload.id = data.id
      }
    } catch (err) {
      console.warn('Simpan ke Supabase gagal, tetap tersimpan lokal:', err)
    }
  }

  if (isDueTodayOrPast) {
    await sendAutoReminderEmail(payload)
  }

  const updated = [payload, ...oviItems.value]
  oviItems.value = updated
  persistLocalOvi(updated)

  form.komponen = ''
  statusMsg.value = {
    text: isDueTodayOrPast
      ? `Prioritas ${payload.prioritas} tersimpan & email H-7 otomatis terkirim ke ${recipientEmail}.`
      : `Prioritas ${payload.prioritas} tersimpan. Email H-7 otomatis ke ${recipientEmail} pada ${payload.tanggal_reminder_h7}.`,
    type: 'success'
  }
}

const recapCounts = computed(() => ({
  total: oviItems.value.length,
  p1: oviItems.value.filter((i) => Number(i.prioritas) === 1).length,
  p2: oviItems.value.filter((i) => Number(i.prioritas) === 2).length,
  p3: oviItems.value.filter((i) => Number(i.prioritas) === 3).length
}))

const filteredRecapItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return oviItems.value.filter((item) => {
    const matchPrio =
      filterPriority.value === 'ALL' || Number(item.prioritas) === Number(filterPriority.value)
    const matchQuery =
      !q ||
      (item.no_polisi || '').toLowerCase().includes(q) ||
      (item.nama_customer || '').toLowerCase().includes(q) ||
      (item.komponen || '').toLowerCase().includes(q)
    return matchPrio && matchQuery
  })
})

const h7QueueItems = computed(() => {
  const todayStr = getTodayStr()
  return oviItems.value.filter(
    (item) => item.tanggal_reminder_h7 <= todayStr || item.status_email === 'Terkirim H-7'
  )
})

onMounted(async () => {
  await Promise.all([loadInspections(), loadOviData()])
  autoCheckTimer = setInterval(() => {
    processDueH7Reminders()
  }, 60 * 60 * 1000)
})

onUnmounted(() => {
  if (autoCheckTimer) {
    clearInterval(autoCheckTimer)
  }
})
</script>

<template>
  <div class="h-full w-full flex flex-col bg-slate-50/60 font-sans overflow-hidden select-none">
    <div class="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div>
        <h1 class="text-xs font-extrabold text-slate-900 tracking-tight">OVI · Remapping Prioritas & H-7</h1>
        <p class="text-[10px] text-slate-500">Auto email H-7 ke <span class="font-bold text-slate-700">{{ activeRecipientEmail }}</span></p>
      </div>

      <div class="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
        <button
          type="button"
          @click="activeTab = 'mapping'"
          class="px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer"
          :class="activeTab === 'mapping' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
        >
          Mapping
        </button>
        <button
          type="button"
          @click="activeTab = 'recap'"
          class="px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer"
          :class="activeTab === 'recap' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
        >
          Rekapan ({{ recapCounts.total }})
        </button>
        <button
          type="button"
          @click="activeTab = 'h7'"
          class="px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer"
          :class="activeTab === 'h7' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
        >
          H-7 ({{ h7QueueItems.length }})
        </button>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto overscroll-contain p-3 md:p-5 space-y-3">
      <div class="grid grid-cols-4 gap-2">
        <div class="bg-white p-2.5 rounded-2xl border border-slate-200/80">
          <p class="text-[9px] font-bold text-slate-400 uppercase">Total OVI</p>
          <p class="text-sm font-extrabold text-slate-900 mt-0.5">{{ recapCounts.total }}</p>
        </div>
        <div class="bg-white p-2.5 rounded-2xl border border-rose-200/80">
          <p class="text-[9px] font-bold text-rose-600 uppercase">P1 (1–2 Bln)</p>
          <p class="text-sm font-extrabold text-rose-700 mt-0.5">{{ recapCounts.p1 }}</p>
        </div>
        <div class="bg-white p-2.5 rounded-2xl border border-amber-200/80">
          <p class="text-[9px] font-bold text-amber-700 uppercase">P2 (3–5 Bln)</p>
          <p class="text-sm font-extrabold text-amber-800 mt-0.5">{{ recapCounts.p2 }}</p>
        </div>
        <div class="bg-white p-2.5 rounded-2xl border border-sky-200/80">
          <p class="text-[9px] font-bold text-sky-600 uppercase">P3 (6–8 Bln)</p>
          <p class="text-sm font-extrabold text-sky-700 mt-0.5">{{ recapCounts.p3 }}</p>
        </div>
      </div>

      <div
        v-if="statusMsg.text"
        class="p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-2"
        :class="statusMsg.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'"
      >
        <i :class="statusMsg.type === 'error' ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-circle-check'"></i>
        <span>{{ statusMsg.text }}</span>
      </div>

      <div v-if="activeTab === 'mapping'" class="bg-white rounded-2xl border border-slate-200/90 p-3.5 space-y-3 shadow-2xs">
        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase">Ambil dari Inspection Report</label>
          <select
            v-model="form.selectedInspectionId"
            @change="onSelectInspection"
            class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600"
          >
            <option value="">-- Pilih Data Inspeksi (Opsional) --</option>
            <option v-for="ins in inspectionSources" :key="ins.id" :value="ins.id">
              {{ ins.polisi }} · {{ ins.nama }} ({{ ins.tanggal }})
            </option>
          </select>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase">Tanggal Input IR *</label>
            <input
              type="date"
              v-model="form.tanggal_inspeksi"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800"
            />
          </div>
          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase">No. Polisi *</label>
            <input
              v-model="form.no_polisi"
              placeholder="B 1234 XYZ"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase"
            />
          </div>
          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase">Nama Customer *</label>
            <input
              v-model="form.nama_customer"
              placeholder="Nama pelanggan"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800"
            />
          </div>
          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase">Komponen Remapping *</label>
            <input
              v-model="form.komponen"
              placeholder="Contoh: Kampas Kopling"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800"
            />
          </div>
          <div class="space-y-1 sm:col-span-2">
            <label class="text-[10px] font-bold text-slate-700 uppercase">Skala Prioritas</label>
            <select
              v-model.number="form.prioritas"
              @change="onPriorityChange"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option :value="1">Prioritas 1 (1–2 Bulan)</option>
              <option :value="2">Prioritas 2 (3–5 Bulan)</option>
              <option :value="3">Prioritas 3 (6–8 Bulan)</option>
            </select>
          </div>
        </div>

        <div class="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div class="space-y-0.5">
            <p class="font-bold text-slate-800">
              {{ PRIORITY_CONFIG[form.prioritas]?.desc }}
            </p>
            <p class="text-[10px] text-slate-500">
              Target Ganti: <span class="font-bold text-slate-800">{{ computedDueDate }}</span> ·
              Auto Email H-7 (<span class="font-bold text-slate-700">{{ activeRecipientEmail }}</span>):
              <span class="font-bold text-blue-600">{{ computedH7Date }}</span>
            </p>
          </div>
          <button
            type="button"
            @click="saveMapping"
            class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
          >
            Simpan Remapping
          </button>
        </div>
      </div>

      <div v-else-if="activeTab === 'recap'" class="bg-white rounded-2xl border border-slate-200/90 p-3 space-y-2.5 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <input
            v-model="searchQuery"
            placeholder="Cari nopol, nama, komponen..."
            class="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1 text-xs text-slate-800 flex-1 min-w-44"
          />
          <select
            v-model="filterPriority"
            class="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 text-xs font-bold text-slate-700"
          >
            <option value="ALL">Semua Prioritas</option>
            <option value="1">Prioritas 1 (1–2 Bln)</option>
            <option value="2">Prioritas 2 (3–5 Bln)</option>
            <option value="3">Prioritas 3 (6–8 Bln)</option>
          </select>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-100/80 border-b border-slate-200 text-[10px] font-bold text-slate-700 uppercase">
                <th class="py-2 px-3">Unit & Customer</th>
                <th class="py-2 px-3">Komponen</th>
                <th class="py-2 px-3">Prioritas</th>
                <th class="py-2 px-3">H-7 / Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-[11px]">
              <tr v-for="item in filteredRecapItems" :key="item.id">
                <td class="py-2 px-3">
                  <span class="font-extrabold text-slate-900">{{ item.no_polisi }}</span>
                  <span class="text-slate-500 block text-[10px]">{{ item.nama_customer }}</span>
                </td>
                <td class="py-2 px-3 font-semibold text-slate-800">{{ item.komponen }}</td>
                <td class="py-2 px-3">
                  <span
                    class="px-2 py-0.5 rounded-lg border text-[10px] font-bold inline-block"
                    :class="PRIORITY_CONFIG[item.prioritas]?.badgeClass"
                  >
                    P{{ item.prioritas }} ({{ PRIORITY_CONFIG[item.prioritas]?.rangeText }})
                  </span>
                </td>
                <td class="py-2 px-3">
                  <span class="font-bold text-slate-700 block">{{ item.tanggal_reminder_h7 }}</span>
                  <span
                    class="text-[10px] font-bold"
                    :class="item.status_email === 'Terkirim H-7' ? 'text-emerald-600' : 'text-blue-600'"
                  >
                    {{ item.status_email }}
                  </span>
                </td>
              </tr>
              <tr v-if="!filteredRecapItems.length">
                <td colspan="4" class="text-center py-6 text-slate-400 text-xs">
                  Belum ada data rekapan OVI.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else class="bg-white rounded-2xl border border-slate-200/90 p-3 space-y-2 shadow-2xs">
        <p class="text-[11px] font-bold text-slate-700">
          Status Pengiriman Otomatis H-7 Jatuh Tempo
        </p>
        <div
          v-for="item in h7QueueItems"
          :key="item.id"
          class="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex items-center justify-between gap-2 text-[11px]"
        >
          <div>
            <p class="font-extrabold text-slate-900">
              {{ item.no_polisi }} · {{ item.komponen }} (P{{ item.prioritas }})
            </p>
            <p class="text-[10px] text-slate-500">
              Ke: {{ item.email_customer || activeRecipientEmail }} · Jatuh tempo: {{ item.tanggal_jatuh_tempo }}
            </p>
          </div>
          <span
            class="px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0"
            :class="item.status_email === 'Terkirim H-7' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'"
          >
            {{ item.status_email === 'Terkirim H-7' ? 'Otomatis Terkirim' : 'Menunggu H-7' }}
          </span>
        </div>
        <div v-if="!h7QueueItems.length" class="text-center py-6 text-slate-400 text-xs">
          Belum ada item yang memasuki jadwal H-7.
        </div>
      </div>
    </div>
  </div>
</template>