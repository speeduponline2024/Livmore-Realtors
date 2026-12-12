import { normalizeTeamPhone, sendTeamWhatsAppText, teamWhatsAppRecipients } from "./team-whatsapp.ts";

type Requirements = Record<string, string>;

const fields = {
  property_type: ["property_type"],
  configuration: ["configuration", "preferred_config", "bhk"],
  location: ["preferred_location", "location"],
  budget: ["budget", "budget_range"],
  timeline: ["timeline", "purchase_timeline"],
  purpose: ["purpose", "buyer_purpose"],
};

export function extractRequirementFields(variables: Record<string, unknown>): Requirements {
  const result: Requirements = {};
  for (const [field, aliases] of Object.entries(fields)) {
    const value = aliases.map(key => variables[key]).find(value =>
      (typeof value === "string" || typeof value === "number") &&
      !/^(?:unknown|pending|not specified|not provided|n\/?a|none|null|undefined|[-–—]+)?$/i.test(String(value).trim()),
    );
    if (value !== undefined) result[field] = String(value).trim().slice(0, 500);
  }
  return result;
}

export function shortenCallAgenda(value: unknown): string {
  if (typeof value !== "string") return "";
  const maxLength = 90;
  const lines = value.replace(/\*\*/g, "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const summary = lines.slice(0, 2).join(" ").replace(/\s+/g, " ");
  if (summary.length < maxLength) return lines.length <= 2 ? summary : summary + "…";
  if (summary.length === maxLength && lines.length <= 2) return summary;
  const shortened = summary.slice(0, maxLength - 1).replace(/\s+\S*$/, "").replace(/[,:;\s]+$/, "");
  return (shortened || summary.slice(0, maxLength - 1)) + "…";
}

export async function dispatchRequirementAlerts(db: any, meta: any, automation: any) {
  if (!meta?.phone_number_id || !meta?.access_token) return;

  const { data: allowed, error: recipientError } = await db.from("livmore_requirement_whatsapp_recipients").select("phone");
  if (recipientError) throw recipientError;
  const allowedPhones = new Set<string>((allowed || []).map(({ phone }: { phone: string }) => phone));
  const phones = [...new Set(teamWhatsAppRecipients(automation).map(entry => normalizeTeamPhone(entry.phone)))]
    .filter(phone => allowedPhones.has(phone));
  if (!phones.length) return;

  const { data: events, error } = await db.rpc("livmore_due_requirements");
  if (error) throw error;

  for (const event of events || []) {
    await db.from("livmore_requirements").update({ attempted_at: new Date().toISOString() }).eq("lead_id", event.lead_id);
    const { data: lead } = await db.from("crm_leads").select("id, title, contact:contacts(phone_number)")
      .eq("id", event.lead_id).maybeSingle();
    if (!lead?.contact?.phone_number) continue;

    const message = [
      "New property requirement",
      "Lead: " + lead.title,
      "Phone: +" + normalizeTeamPhone(lead.contact.phone_number),
      ...Object.entries(event.fields).map(([key, value]) => key.replaceAll("_", " ") + ": " + value),
    ].join("\n");

    const { error: prepareError } = await db.from("livmore_requirement_deliveries")
      .upsert(phones.map(recipient => ({ channel: "whatsapp", recipient, lead_id: event.lead_id })), {
        onConflict: "lead_id,channel,recipient", ignoreDuplicates: true,
      });
    if (prepareError) throw prepareError;

    const windowStart = new Date(Date.now() - 86_400_000).toISOString();
    await Promise.all(phones.map(async recipient => {
      const { data: contact } = await db.from("contacts").select("id").eq("phone_number", recipient).maybeSingle();
      if (!contact) return;
      const { data: recent } = await db.from("messages").select("id")
        .eq("contact_id", contact.id).eq("direction", "inbound")
        .gte("created_at", windowStart).limit(1).maybeSingle();
      if (!recent) return;

      const { data: stillDue, error: dueError } = await db.rpc("livmore_due_requirements", { p_lead_id: event.lead_id });
      if (dueError) throw dueError;
      if (!stillDue?.length) return;

      const { data: claimed, error: claimError } = await db.from("livmore_requirement_deliveries")
        .update({ status: "sending" }).eq("lead_id", event.lead_id)
        .eq("channel", "whatsapp").eq("recipient", recipient)
        .eq("status", "pending").select("lead_id").maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) return;

      let status = "uncertain";
      let providerId: string | null = null;
      let detail: string | null = null;
      try {
        const result = await sendTeamWhatsAppText(meta, recipient, message);
        providerId = result.messageId || null;
        if (providerId) status = "accepted";
        else if (result.status === 429 || result.errorCode === 131047) status = "pending";
        else if (result.status >= 400 && result.status < 500) status = "failed";
        if (status !== "accepted") detail = "WhatsApp response " + result.status;
      } catch {
        detail = "WhatsApp response unavailable. Verify delivery before retrying.";
      }

      const { error: resultError } = await db.from("livmore_requirement_deliveries")
        .update({ status, provider_id: providerId, error: detail })
        .eq("lead_id", event.lead_id).eq("channel", "whatsapp").eq("recipient", recipient);
      if (resultError) throw resultError;
      if (status !== "pending") {
        await db.from("crm_notes").insert({
          lead_id: event.lead_id,
          author_name: "Requirement Alerts",
          content: "WhatsApp requirement alert: " + status + "." + (detail ? " " + detail : ""),
        });
      }
    }));

    const { data: outcomes }: { data: { status: string }[] | null } =
      await db.from("livmore_requirement_deliveries").select("status")
        .eq("lead_id", event.lead_id).eq("channel", "whatsapp").in("recipient", phones);
    if (outcomes?.length === phones.length && outcomes.every(outcome =>
      ["accepted", "failed", "uncertain"].includes(outcome.status),
    )) {
      await db.from("livmore_requirements").update({ processed_at: new Date().toISOString() })
        .eq("lead_id", event.lead_id).is("processed_at", null);
    }
  }
}

