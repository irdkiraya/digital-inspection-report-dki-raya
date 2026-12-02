import { supabase } from '../supabase'
import { getAllowedProfileIds } from '../utils'

function resolveTargetIds(profileId) {
  const allowed = getAllowedProfileIds()
  if (allowed && allowed.length) return allowed
  return profileId ? [profileId] : []
}

// Ambil data kedatangan berdasarkan tanggal dan cabang/role aktif
export async function fetchAttendanceByDate(profileId, tanggal) {
  const targetIds = resolveTargetIds(profileId)
  const { data, error } = await supabase
    .from('attendance')
    .select('*')
    .in('id_profile', targetIds)
    .eq('tanggal', tanggal)
    .order('created_at', { ascending: false })

  if (error) return { data: [], error: error.message }
  return { data, error: null }
}

// Ambil statistik kumulatif Actual/Realtime (dari awal s/d upToDate)
export async function fetchCumulativeAttendanceStats(profileId, upToDate) {
  try {
    const targetIds = resolveTargetIds(profileId)

    const { count: totalReports, error: errReports } = await supabase
      .from('inspeksi')
      .select('id', { count: 'exact', head: true })
      .in('id_profile', targetIds)
      .lte('tanggal', upToDate)

    if (errReports) throw errReports

    const { count: totalKedatangan, error: errAtt } = await supabase
      .from('attendance')
      .select('id', { count: 'exact', head: true })
      .in('id_profile', targetIds)
      .eq('status_hadir', true)
      .lte('tanggal', upToDate)

    if (errAtt) throw errAtt

    return {
      totalReports: totalReports || 0,
      totalKedatangan: totalKedatangan || 0,
      error: null
    }
  } catch (err) {
    console.error('Gagal memuat statistik kedatangan kumulatif:', err.message)
    return {
      totalReports: 0,
      totalKedatangan: 0,
      error: err.message
    }
  }
}

// Cek apakah nomor polisi sudah terdaftar di inspeksi untuk menarik datanya
export async function checkInspectionByPolisi(profileId, polisi) {
  const targetIds = resolveTargetIds(profileId)
  const cleanPolisi = polisi.trim().toUpperCase()

  const { data, error } = await supabase
    .from('inspeksi')
    .select('*')
    .in('id_profile', targetIds)
    .order('created_at', { ascending: false })

  if (error || !data || data.length === 0) return null

  const found = data.find(row => {
    const detail = typeof row.data_inspeksi === 'string'
      ? JSON.parse(row.data_inspeksi)
      : (row.data_inspeksi || {})
    const rowPolisi = (row.polisi || detail.polisi || '').trim().toUpperCase()
    return rowPolisi === cleanPolisi
  })

  if (!found) return null

  const detail = typeof found.data_inspeksi === 'string'
    ? JSON.parse(found.data_inspeksi)
    : (found.data_inspeksi || {})

  return {
    ...detail,
    ...found,
    items: found.items || detail.items || []
  }
}

// Simpan data kedatangan baru
export async function insertAttendance(profileId, tanggal, polisi, statusHadir) {
  const { error } = await supabase
    .from('attendance')
    .insert([{
      id_profile: profileId,
      tanggal,
      polisi: polisi.toUpperCase().trim(),
      status_hadir: statusHadir
    }])

  if (error) {
    if (error.code === '23505') {
      return { success: false, error: 'Nomor polisi ini sudah diinput untuk tanggal tersebut.' }
    }
    return { success: false, error: error.message }
  }
  return { success: true }
}

// Update status checklist kedatangan
export async function updateAttendanceStatus(id, statusHadir) {
  const { error } = await supabase
    .from('attendance')
    .update({ status_hadir: statusHadir })
    .eq('id', id)

  if (error) return { success: false, error: error.message }
  return { success: true }
}