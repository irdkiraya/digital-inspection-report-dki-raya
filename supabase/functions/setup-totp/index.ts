import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as OTPAuth from "https://esm.sh/otpauth@9.2.2";

const corsHeaders = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
if (req.method === "OPTIONS") {
return new Response("ok", { headers: corsHeaders });
}
try {
const { email } = await req.json();
if (!email) {
  return new Response(JSON.stringify({ error: "Email wajib diisi." }), {
    status: 400,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
);
const secret = new OTPAuth.Secret({ size: 20 });
const totp = new OTPAuth.TOTP({
  issuer: "Astra Daihatsu IR",
  label: email,
  algorithm: "SHA1",
  digits: 6,
  period: 30,
  secret,
});
const { error } = await supabase
  .from("profile")
  .update({ totp_secret: secret.base32 })
  .eq("email", email);
if (error) throw error;
return new Response(
  JSON.stringify({ secret: secret.base32, otpauth_url: totp.toString() }),
  { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
);
} catch (err) {
return new Response(JSON.stringify({ error: err.message }), {
  status: 500,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});
}
});
