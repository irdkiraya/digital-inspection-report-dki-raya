import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import nodemailer from 'npm:nodemailer@6.9.13'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}

const BRANCH_ACCOUNTS = {
  serang: {
    senderName: 'OVI Serang',
    defaultUser: 'irserang@gmail.com',
    defaultPass: 'hfuycywjadqgubhd',
    userEnv: 'GMAIL_SERANG_USER',
    passEnv: 'GMAIL_SERANG_PASS',
    recipients: ['bejo.margono@dso.astra.co.id']
  },
  citra: {
    senderName: 'OVI Citraraya',
    defaultUser: 'ircitraraya@gmail.com',
    defaultPass: 'ijpwlxhwpsdifvkb',
    userEnv: 'GMAIL_CITRA_USER',
    passEnv: 'GMAIL_CITRA_PASS',
    recipients: ['panji.suhardiman@dso.astra.co.id']
  }
}

function resolveBranchAccount(payload: Record<string, unknown>) {
  const hint = [
    payload.from,
    payload.id_profile,
    payload.cabang,
    payload.branch,
    payload.polisi
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  const cfg =
    hint.includes('serang') || hint.includes('irserang')
      ? BRANCH_ACCOUNTS.serang
      : BRANCH_ACCOUNTS.citra

  const user = (Deno.env.get(cfg.userEnv) || cfg.defaultUser).trim()
  const rawPass = Deno.env.get(cfg.passEnv) || cfg.defaultPass
  const pass = rawPass.replace(/\s+/g, '')

  return {
    senderName: cfg.senderName,
    user,
    pass,
    recipients: cfg.recipients
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const payload = await req.json()
    const account = resolveBranchAccount(payload)
    const recipients =
      Array.isArray(payload.recipients) && payload.recipients.length > 0
        ? payload.recipients
        : account.recipients

    if (!account.pass) {
      return new Response(
        JSON.stringify({
          error: `App Password Gmail untuk ${account.user} kosong`
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      )
    }

    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: account.user,
        pass: account.pass
      }
    })

    const fromFormatted = `${account.senderName} <${account.user}>`

    const info = await transporter.sendMail({
      from: fromFormatted,
      to: recipients.join(', '),
      subject: payload.subject || `Laporan OVI - ${payload.polisi || ''}`,
      text: payload.body || ''
    })

    return new Response(
      JSON.stringify({
        ok: true,
        from: fromFormatted,
        to: recipients,
        messageId: info.messageId
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    )
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Gagal mengirim email via Gmail SMTP'
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    )
  }
})