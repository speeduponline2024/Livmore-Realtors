import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function fetchMetaMediaUrl(mediaId: string, accessToken?: string): Promise<string | null> {
  if (!mediaId || !accessToken) return null;
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.url || null;
  } catch (err) {
    console.error("Failed to fetch media url from Meta:", err);
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const url = new URL(req.url);

  // 1. Meta Webhook Verification (GET)
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    // Fetch configured verify_token from meta_settings
    const { data: settings } = await supabase
      .from("meta_settings")
      .select("verify_token")
      .limit(1)
      .maybeSingle();

    const expectedToken = settings?.verify_token || "fraxxo_meta_verify_2026";

    if (mode === "subscribe" && token === expectedToken) {
      console.log("Meta webhook verified successfully!");
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    console.warn("Meta webhook verification failed. Expected:", expectedToken, "Got:", token);
    return new Response("Forbidden", { status: 403 });
  }

  // 2. Incoming Meta Webhook Event (POST)
  if (req.method === "POST") {
    try {
      const payload = await req.json();

      // Check if this is a WhatsApp status update or message event
      const entry = payload?.entry?.[0];
      const change = entry?.changes?.[0];
      const value = change?.value;

      if (!value) {
        return new Response(JSON.stringify({ status: "ignored" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Handle message statuses (sent, delivered, read, failed)
      if (value.statuses && value.statuses.length > 0) {
        for (const statusObj of value.statuses) {
          const wamid = statusObj.id;
          const status = statusObj.status; // "sent", "delivered", "read", "failed"
          let errorText: string | null = null;

          if (status === "failed") {
            if (statusObj.errors && statusObj.errors.length > 0) {
              const err = statusObj.errors[0];
              const code = err.code ? `[Meta Error ${err.code}] ` : "";
              const title = err.title || err.message || "Delivery Failed";
              const detail = err.error_data?.details ? `: ${err.error_data.details}` : "";
              errorText = `${code}${title}${detail}`.trim();
            } else {
              errorText = "WhatsApp delivery failed (rejected by recipient or network)";
            }
          }

          const updatePayload: Record<string, unknown> = { status };
          if (errorText) {
            updatePayload.error_message = errorText;
          }

          const { data: updatedMsg } = await supabase
            .from("messages")
            .update(updatePayload)
            .eq("meta_message_id", wamid)
            .select("id, conversation_id, template_name, body")
            .maybeSingle();

          if (status === "failed" && updatedMsg?.conversation_id) {
            await supabase
              .from("conversations")
              .update({
                last_message_text: `⚠️ [Delivery Failed: ${updatedMsg.template_name || updatedMsg.body?.slice(0, 30) || "Message"}]`,
                last_message_at: new Date().toISOString(),
              })
              .eq("id", updatedMsg.conversation_id);
          }
        }
      }

      // Fetch Meta access token for fetching media URLs if available
      const { data: metaConfig } = await supabase
        .from("meta_settings")
        .select("access_token")
        .limit(1)
        .maybeSingle();
      const metaAccessToken = metaConfig?.access_token;

      // Handle incoming messages
      if (value.messages && value.messages.length > 0) {
        for (const msg of value.messages) {
          const fromPhone = msg.from; // e.g. "919876543210"
          const wamid = msg.id;
          const contactProfile = value.contacts?.find((c: { wa_id: string }) => c.wa_id === fromPhone);
          const contactName = contactProfile?.profile?.name || `WhatsApp User (${fromPhone})`;

          // 1. Upsert Contact
          const { data: contact } = await supabase
            .from("contacts")
            .upsert(
              {
                phone_number: fromPhone,
                wa_id: fromPhone,
                name: contactName,
                last_message_at: new Date().toISOString(),
              },
              { onConflict: "phone_number" }
            )
            .select()
            .single();

          if (!contact) continue;

          // Determine message type and text body
          let body = "";
          let mediaUrl: string | null = null;
          let mediaType: string | null = null;
          let messageType = msg.type || "text";

          if (msg.type === "text") {
            body = msg.text?.body || "";
            messageType = "text";
          } else if (msg.type === "interactive") {
            const interactive = msg.interactive;
            if (interactive.type === "button_reply") {
              body = interactive.button_reply?.title || "[Button Selected]";
              messageType = "interactive";
            } else if (interactive.type === "list_reply") {
              const itemTitle = interactive.list_reply?.title || "";
              const itemDesc = interactive.list_reply?.description ? ` (${interactive.list_reply.description})` : "";
              body = `${itemTitle}${itemDesc}` || "[List Item Selected]";
              messageType = "interactive";
            }
          } else if (msg.type === "button") {
            // Quick reply button on a template message
            body = msg.button?.text || "[Quick Reply Button Clicked]";
            messageType = "button";
          } else if (msg.type === "image") {
            body = msg.image?.caption || "📷 [Image]";
            mediaType = msg.image?.mime_type || "image/jpeg";
            messageType = "image";
            if (msg.image?.id) {
              mediaUrl = await fetchMetaMediaUrl(msg.image.id, metaAccessToken);
            }
          } else if (msg.type === "video") {
            body = msg.video?.caption || "🎥 [Video]";
            mediaType = msg.video?.mime_type || "video/mp4";
            messageType = "video";
            if (msg.video?.id) {
              mediaUrl = await fetchMetaMediaUrl(msg.video.id, metaAccessToken);
            }
          } else if (msg.type === "document") {
            const docName = msg.document?.filename || msg.document?.caption || "Document";
            body = `📄 [Document] ${docName}`;
            mediaType = msg.document?.mime_type || "application/pdf";
            messageType = "document";
            if (msg.document?.id) {
              mediaUrl = await fetchMetaMediaUrl(msg.document.id, metaAccessToken);
            }
          } else if (msg.type === "audio") {
            const isVoice = msg.audio?.voice;
            body = isVoice ? "🎤 [Voice Note]" : "🎵 [Audio Message]";
            mediaType = msg.audio?.mime_type || "audio/ogg";
            messageType = "audio";
            if (msg.audio?.id) {
              mediaUrl = await fetchMetaMediaUrl(msg.audio.id, metaAccessToken);
            }
          } else if (msg.type === "sticker") {
            body = "🏷️ [Sticker]";
            mediaType = msg.sticker?.mime_type || "image/webp";
            messageType = "sticker";
            if (msg.sticker?.id) {
              mediaUrl = await fetchMetaMediaUrl(msg.sticker.id, metaAccessToken);
            }
          } else if (msg.type === "location") {
            const loc = msg.location;
            const locName = loc?.name ? `${loc.name}: ` : "";
            const locAddr = loc?.address || `${loc?.latitude}, ${loc?.longitude}`;
            body = `📍 [Location] ${locName}${locAddr}`;
            mediaUrl = (loc?.latitude && loc?.longitude) ? `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}` : null;
            mediaType = "location";
            messageType = "location";
          } else if (msg.type === "contacts") {
            const c = msg.contacts?.[0];
            const cName = c?.name?.formatted_name || "Contact";
            const cPhone = c?.phones?.[0]?.phone || "";
            body = `👤 [Contact Card] ${cName}${cPhone ? ` (${cPhone})` : ""}`;
            mediaType = "contact";
            messageType = "contacts";
          } else if (msg.type === "reaction") {
            body = `Reaction: ${msg.reaction?.emoji || "❤️"}`;
            messageType = "reaction";
          } else {
            body = `[${msg.type || "Message"}]`;
            messageType = msg.type || "text";
          }

          // 2. Upsert Conversation (24h window reset)
          const now = new Date();
          const sessionExpire = new Date(now.getTime() + 24 * 60 * 60 * 1000);

          const { data: existingConv } = await supabase
            .from("conversations")
            .select("id, unread_count, agent_mode")
            .eq("contact_id", contact.id)
            .maybeSingle();

          let conversationId = existingConv?.id;
          const convAgentMode = existingConv?.agent_mode || "ai";

          if (!existingConv) {
            const { data: newConv } = await supabase
              .from("conversations")
              .insert({
                contact_id: contact.id,
                last_message_text: body,
                last_message_at: now.toISOString(),
                last_incoming_at: now.toISOString(),
                session_expire_at: sessionExpire.toISOString(),
                unread_count: 1,
                status: "open",
                agent_mode: "ai",
              })
              .select("id, agent_mode")
              .single();
            conversationId = newConv?.id;
          } else {
            await supabase
              .from("conversations")
              .update({
                last_message_text: body,
                last_message_at: now.toISOString(),
                last_incoming_at: now.toISOString(),
                session_expire_at: sessionExpire.toISOString(),
                unread_count: (existingConv.unread_count || 0) + 1,
                status: "open",
              })
              .eq("id", existingConv.id);
          }

          // 3. Save incoming message
          await supabase.from("messages").insert({
            conversation_id: conversationId,
            contact_id: contact.id,
            meta_message_id: wamid,
            direction: "inbound",
            sender_type: "contact",
            message_type: messageType,
            body: body,
            media_url: mediaUrl,
            media_type: mediaType,
            raw_payload: msg,
            status: "delivered",
          });

          // 4. Auto-Lead Creation in CRM (if new contact without lead)
          const { data: existingLead } = await supabase
            .from("crm_leads")
            .select("id")
            .eq("contact_id", contact.id)
            .maybeSingle();

          let leadId = existingLead?.id;

          if (!existingLead) {
            const { data: newLeadStage } = await supabase
              .from("crm_stages")
              .select("id")
              .eq("slug", "new-lead")
              .maybeSingle();

            const { data: createdLead } = await supabase
              .from("crm_leads")
              .insert({
                contact_id: contact.id,
                stage_id: newLeadStage?.id || null,
                title: `${contactName} - ${fromPhone}`,
                priority: "medium",
                custom_variables: {
                  source: "WhatsApp Incoming",
                },
              })
              .select("id")
              .single();

            leadId = createdLead?.id;
          }

          // 5. Asynchronously forward to external n8n / automation webhook (ONLY if AI mode is active)
          if (convAgentMode === "human") {
            console.log(`[Human Mode Active] Skipping outbound webhook dispatch for contact ${contact.id} (${fromPhone})`);
          } else {
            const { data: autoSettings } = await supabase
              .from("automation_settings")
              .select("outbound_webhook_url, is_outbound_enabled")
              .limit(1)
              .maybeSingle();

            if (autoSettings?.is_outbound_enabled && autoSettings?.outbound_webhook_url) {
              try {
                fetch(autoSettings.outbound_webhook_url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    event: "whatsapp_message_received",
                    timestamp: now.toISOString(),
                    contact: {
                      id: contact.id,
                      phone_number: fromPhone,
                      name: contactName,
                    },
                    lead_id: leadId,
                    agent_mode: "ai",
                    message: {
                      id: wamid,
                      type: msg.type,
                      body: body,
                      timestamp: msg.timestamp,
                    },
                  }),
                }).catch((e: Error) => console.error("Error forwarding to n8n webhook:", e));
              } catch (err) {
                console.error("n8n dispatch failed:", err);
              }
            }
          }
        }
      }

      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Internal error";
      console.error("Error processing Meta webhook:", err);
      return new Response(JSON.stringify({ error: errorMessage }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  return new Response("Method Not Allowed", { status: 405 });
});
