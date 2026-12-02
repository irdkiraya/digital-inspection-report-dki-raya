import { supabase } from '../supabase'
import { getAllowedProfileIds } from '../utils'

/**
 * Mengambil daftar Service Advisor berdasarkan id_profile (atau gabungan tim Serang untuk Mekanik/Kabeng)
 */
export async function fetchAdvisorsByProfile(profileId) {
  try {
    const allowedIds = getAllowedProfileIds()
    let targetIds = allowedIds.length ? allowedIds : [profileId]

    const serangTeamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
    if (serangTeamIds.length) {
      targetIds = serangTeamIds
    }

    const { data, error } = await supabase
      .from('advisor')
      .select('nama,phone')
      .in('id_profile', targetIds)
      .order('nama', { ascending: true })

    if (error) throw error

    // Hapus duplikat nama advisor agar dropdown rapi
    const uniqueAdvisors = []
    const seen = new Set()
    for (const item of (data || [])) {
      const key = item.nama?.trim().toLowerCase()
      if (key && !seen.has(key)) {
        seen.add(key)
        uniqueAdvisors.push(item)
      }
    }

    return { data: uniqueAdvisors, error: null }
  } catch (err) {
    console.error('Gagal memuat advisor:', err.message)
    return { data: [], error: err.message }
  }
}

/**
 * Mengambil daftar inspeksi sesuai hak akses user (Firman & Saira terpisah, Kabeng tergabung)
 */
export async function fetchInspectionsByProfile(profileId) {
  try {
    const allowedIds = getAllowedProfileIds()
    const targetIds = allowedIds.length ? allowedIds : [profileId]

    const { data, error } = await supabase
      .from('inspeksi')
      .select('*')
      .in('id_profile', targetIds)
      .order('tanggal', { ascending: false })

    if (error) throw error

    // Mapping struktur kolom JSONB data_inspeksi ke format tampilan UI
    const formatted = (data || []).map(row => {
      const detail = typeof row.data_inspeksi === 'string'
        ? JSON.parse(row.data_inspeksi)
        : (row.data_inspeksi || {})

      return {
        ...detail,
        id: row.id,
        id_profile: row.id_profile,
        tanggal: row.tanggal || detail.tanggal,
        foto_url: row.foto_url || detail.foto_url || null,
        created_at: row.created_at
      }
    })

    return { data: formatted, error: null }
  } catch (err) {
    console.error('Gagal memuat data inspeksi:', err.message)
    return { data: [], error: err.message }
  }
}

/**
 * Upload satu file foto inspeksi ke Supabase Storage dan kembalikan Public URL-nya
 */
export async function uploadInspectionPhoto(file, profileId) {
  try {
    const fileExt = file.name.split('.').pop()
    const fileName = `${profileId}/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${fileExt}`

    const { error: uploadError } = await supabase.storage
      .from('inspection-photos')
      .upload(fileName, file, { cacheControl: '3600', upsert: false })

    if (uploadError) throw uploadError

    const { data } = supabase.storage
      .from('inspection-photos')
      .getPublicUrl(fileName)

    return { url: data.publicUrl, error: null }
  } catch (err) {
    console.error('Gagal upload foto:', err.message)
    return { url: null, error: err.message }
  }
}

/**
 * Menyimpan data inspeksi baru atau memperbarui data yang sudah ada (Format JSONB data_inspeksi)
 */
export async function saveInspectionRecord(record, profileId, isEdit = false) {
  try {
    const validItems = (record.items || []).filter(i => i.jasa && i.jasa.trim() !== '').slice(0, 30)
    if (!validItems.length) {
      return { success: false, error: 'Minimal harus ada satu baris jasa atau sparepart yang diisi.' }
    }

    const serializedPhotos =
      Array.isArray(record.photos) && record.photos.length > 0
        ? JSON.stringify(record.photos)
        : (record.foto_url || null)

    const payloadJson = {
      nama: record.nama.trim(),
      advisor: record.advisor,
      telp: record.telp || '',
      namaMekanik: record.namaMekanik || '',
      polisi: (record.polisi || '').toUpperCase(),
      rencana: record.rencana || '',
      items: validItems.map(item => ({
        jasa: item.jasa.trim(),
        qty: Number(item.qty) || 1,
        harga: Number(item.harga) || 0
      })),
      total: validItems.reduce((sum, item) => sum + ((Number(item.qty) || 1) * (Number(item.harga) || 0)), 0)
    }

    if (isEdit) {
      const allowedIds = getAllowedProfileIds()
      const targetIds = allowedIds.length ? allowedIds : [profileId]

      const { error: headerErr } = await supabase
        .from('inspeksi')
        .update({
          tanggal: record.tanggal,
          data_inspeksi: payloadJson,
          foto_url: serializedPhotos
        })
        .eq('id', record.id)
        .in('id_profile', targetIds)

      if (headerErr) throw headerErr

      return { success: true, message: `Laporan inspeksi nomor ${record.id} berhasil diperbarui.` }
    } else {
      const { data: inserted, error: headerErr } = await supabase
        .from('inspeksi')
        .insert([{
          id_profile: profileId,
          tanggal: record.tanggal,
          data_inspeksi: payloadJson,
          foto_url: serializedPhotos
        }])
        .select('id')
        .single()

      if (headerErr) throw headerErr

      return {
        success: true,
        message: `Laporan inspeksi baru (${inserted?.id || ''}) berhasil disimpan ke database.`
      }
    }
  } catch (err) {
    console.error('Database Error:', err)
    return {
      success: false,
      error: err.message || 'Terjadi kesalahan saat berkomunikasi dengan server database.'
    }
  }
}

/**
 * Menghapus data laporan inspeksi berdasarkan ID
 */
export async function deleteInspectionRecord(id, profileId) {
  try {
    const allowedIds = getAllowedProfileIds()
    const targetIds = allowedIds.length ? allowedIds : [profileId]

    const { error: headerErr } = await supabase
      .from('inspeksi')
      .delete()
      .eq('id', id)
      .in('id_profile', targetIds)

    if (headerErr) throw headerErr

    return { success: true, message: 'Data inspeksi berhasil dihapus.' }
  } catch (err) {
    console.error('Gagal menghapus data:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Mengambil statistik kumulatif sesuai hak akses user
 */
export async function fetchCumulativeStats(profileId, upToDate = null) {
  try {
    const allowedIds = getAllowedProfileIds()
    const targetIds = allowedIds.length ? allowedIds : [profileId]

    let queryReports = supabase
      .from('inspeksi')
      .select('id, data_inspeksi')
      .in('id_profile', targetIds)

    if (upToDate) {
      queryReports = queryReports.lte('tanggal', upToDate)
    }

    const { data, error } = await queryReports
    if (error) throw error

    const totalReports = (data || []).length
    const totalKedatangan = (data || []).filter(row => {
      const detail = typeof row.data_inspeksi === 'string'
        ? JSON.parse(row.data_inspeksi)
        : (row.data_inspeksi || {})
      return Boolean(detail.sudahDatang || detail.statusKedatangan === 'Datang')
    }).length

    const persentase = totalReports > 0
      ? Math.round((totalKedatangan / totalReports) * 100)
      : 0

    return {
      totalReports,
      totalKedatangan,
      persentase,
      error: null
    }
  } catch (err) {
    console.error('Gagal memuat statistik kumulatif:', err.message)
    return {
      totalReports: 0,
      totalKedatangan: 0,
      persentase: 0,
      error: err.message
    }
  }
}