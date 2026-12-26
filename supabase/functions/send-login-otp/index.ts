import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const corsHeaders = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
if (req.method === "OPTIONS") {
return new Response("ok", { headers: corsHeaders });
}

try {
const { to, code, login_email } = await req.json();

if (!to || !code) {
  return new Response(
    JSON.stringify({ sent: false, error: "Tujuan email dan kode OTP wajib ada." }),
    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

const smtpUser = Deno.env.get("GMAIL_SENDER_EMAIL") || "ircitraraya@gmail.com";
const smtpPass = Deno.env.get("GMAIL_APP_PASSWORD");
const senderName = Deno.env.get("OTP_SENDER_NAME") || "IR Digitalisasi";

if (!smtpPass) {
  return new Response(
    JSON.stringify({ sent: false, error: "GMAIL_APP_PASSWORD belum dikonfigurasi di Supabase Secrets." }),
    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

const client = new SMTPClient({
  connection: {
    hostname: "smtp.gmail.com",
    port: 465,
    tls: true,
    auth: {
      username: smtpUser,
      password: smtpPass,
    },
  },
});

await client.send({
  from: `${senderName} <${smtpUser}>`,
  to,
  subject: `Kode OTP Login (${login_email || "Citra Raya"}): ${code}`,
  content: `Kode OTP login Anda adalah ${code}. Kode berlaku selama 3 menit.`,
  html: `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #0f172a;">
      <h3>Verifikasi Kode OTP Login</h3>
      <p>Akun login: <strong>${login_email || "-"}</strong></p>
      <p>Kode OTP 6 digit Anda:</p>
      <div style="font-size: 24px; font-weight: bold; letter-spacing: 6px; margin: 12px 0;">${code}</div>
      <p style="font-size: 12px; color: #475569;">Kode berlaku selama 3 menit. Jangan bagikan kode ini kepada siapa pun.</p>
    </div>
  `,
});

await client.close();

return new Response(
  JSON.stringify({ sent: true }),
  { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
);
} catch (err) {
return new Response(
  JSON.stringify({ sent: false, error: err?.message || "Gagal mengirim email OTP." }),
  { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
);
}
});
