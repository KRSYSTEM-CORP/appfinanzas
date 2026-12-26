import "server-only";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

async function send(to: string, subject: string, html: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.INVEX_RESEND_FROM_EMAIL ?? process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, html }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function sendInvexVerificationCode(to: string, code: string): Promise<boolean> {
  return send(to, "Confirma tu correo — Invex", `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#20242b">
      <p style="font-size:13px;letter-spacing:2px;font-weight:700;color:#315e7a">INVEX · KR SYSTEM</p>
      <h1 style="font-size:22px">Confirma tu correo</h1>
      <p>Usa este código para enviar la solicitud de acceso a Invex:</p>
      <p style="font-size:32px;font-weight:700;letter-spacing:7px;text-align:center;margin:28px 0">${escapeHtml(code)}</p>
      <p>El código vence en 10 minutos. Si no iniciaste este registro, puedes ignorar el correo.</p>
    </div>
  `);
}

export function sendInvexApprovalNotice(to: string, companyName: string, approved: boolean, reason?: string): Promise<boolean> {
  const safeCompany = escapeHtml(companyName);
  const content = approved
    ? `<p>La solicitud de <strong>${safeCompany}</strong> fue aprobada. Ya puedes iniciar sesión en <a href="https://invex.krsystem-corp.com/login">Invex</a>.</p>`
    : `<p>La solicitud de <strong>${safeCompany}</strong> no fue aprobada.</p><p>Motivo: ${escapeHtml(reason ?? "No especificado")}</p>`;
  return send(to, approved ? "Tu acceso a Invex fue aprobado" : "Actualización de tu solicitud de Invex", `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#20242b">
      <p style="font-size:13px;letter-spacing:2px;font-weight:700;color:#315e7a">INVEX · KR SYSTEM</p>
      <h1 style="font-size:22px">Actualización de acceso</h1>${content}
    </div>
  `);
}

export function sendInvexAppealNotice(to: string, companyName: string, approved: boolean, reason: string): Promise<boolean> {
  return send(to, "Respuesta a tu apelación — Invex", `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#20242b">
      <p style="font-size:13px;font-weight:700;color:#315e7a">INVEX · KR SYSTEM</p>
      <h1 style="font-size:22px">Apelación ${approved ? "aprobada" : "rechazada"}</h1>
      <p>KR System revisó la apelación de <strong>${escapeHtml(companyName)}</strong>.</p>
      <p>Respuesta: ${escapeHtml(reason)}</p>
      <p><a href="https://invex.krsystem-corp.com/login">Abrir Invex</a></p>
    </div>
  `);
}
