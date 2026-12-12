interface TeamRecipient {
  id?: string;
  name: string;
  phone: string;
}

export function teamWhatsAppRecipients(settings: {
  is_team_call_notification_enabled?: boolean;
  team_notification_recipients?: Array<{ id?: string; name?: string; phone?: string; is_enabled?: boolean }>;
  team_call_notification_phone?: string;
} | null): TeamRecipient[] {
  if (settings?.is_team_call_notification_enabled === false) return [];
  const configured = Array.isArray(settings?.team_notification_recipients) ? settings.team_notification_recipients : [];
  const recipients = configured
    .filter(recipient => recipient && recipient.is_enabled !== false && typeof recipient.phone === "string" && recipient.phone.trim())
    .map(recipient => ({ id: recipient.id, name: recipient.name || "Team Member", phone: recipient.phone!.trim() }));
  return recipients.length || !settings?.team_call_notification_phone
    ? recipients
    : [{ id: "default", name: "Team Lead", phone: settings.team_call_notification_phone.trim() }];
}

export function normalizeTeamPhone(value: unknown): string {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export async function sendTeamWhatsAppText(
  meta: { phone_number_id: string; access_token: string },
  recipient: string,
  message: string,
) {
  const response = await fetch(`https://graph.facebook.com/v21.0/${meta.phone_number_id}/messages`, {
    method: "POST",
    signal: AbortSignal.timeout(6000),
    headers: { Authorization: `Bearer ${meta.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "text",
      text: { preview_url: false, body: message },
    }),
  });
  const data = await response.json().catch(() => ({}));
  return {
    status: response.status,
    messageId: response.ok ? (data.messages?.[0]?.id as string | undefined) : undefined,
    errorCode: Number(data.error?.code),
    error: typeof data.error?.message === "string" ? data.error.message : "WhatsApp API dispatch error",
  };
}
