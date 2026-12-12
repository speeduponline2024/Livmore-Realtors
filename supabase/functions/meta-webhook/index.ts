import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALLOWED_DB_MESSAGE_TYPES = new Set([
  "text",
  "template",
  "image",
  "video",
  "audio",
  "document",
  "interactive",
  "location",
  "contacts",
  "reaction",
  "button",
  "sticker",
]);

let chatBucketReady = false;

// Ensure storage bucket exists for permanent media storage
async function ensureChatMediaBucket(supabase: any): Promise<string> {
  if (chatBucketReady) return "chat-media";
  try {
    const { data: bucket, error: bucketErr } = await supabase.storage.getBucket("chat-media");
    if (!bucket || bucketErr) {
      const { error: createErr } = await supabase.storage.createBucket("chat-media", {
        public: true,
        fileSizeLimit: 52428800, // 50MB
      });
      if (createErr) {
        console.warn("Could not create chat-media bucket, fallback to media bucket:", createErr.message);
        return "media";
      }
    }
    chatBucketReady = true;
    return "chat-media";
  } catch (err) {
    console.warn("Bucket check exception, fallback to media bucket:", err);
    return "media";
  }
}

// Convert Uint8Array to Base64 in chunks
function bufferToBase64(buffer: Uint8Array): string {
  let binary = "";
  const len = buffer.byteLength;
  const chunkSize = 8192;
  for (let i = 0; i < len; i += chunkSize) {
    binary += String.fromCharCode.apply(
      null,
      buffer.subarray(i, Math.min(i + chunkSize, len)) as unknown as number[]
    );
  }
  return btoa(binary);
}

// Download incoming media from Meta CDN using accessToken and save permanently in Supabase Storage
async function downloadAndStoreMetaMedia(
  supabase: any,
  mediaId: string,
  accessToken: string,
  fallbackMimeType?: string,
  originalFilename?: string
): Promise<{ publicUrl: string | null; buffer: Uint8Array | null; mimeType: string }> {
  if (!mediaId || !accessToken) {
    return { publicUrl: null, buffer: null, mimeType: fallbackMimeType || "" };
  }

  try {
    // 1. Query Meta Graph API for authenticated media URL
    const metaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaRes.ok) {
      const errText = await metaRes.text();
      console.error(`Meta media info fetch failed for id ${mediaId}: [${metaRes.status}] ${errText}`);
      return { publicUrl: null, buffer: null, mimeType: fallbackMimeType || "" };
    }

    const metaData = await metaRes.json();
    const downloadUrl = metaData.url;
    const mimeType = metaData.mime_type || fallbackMimeType || "application/octet-stream";

    if (!downloadUrl) {
      console.error("Meta media info did not contain url:", metaData);
      return { publicUrl: null, buffer: null, mimeType };
    }

    // 2. Fetch the binary data using Meta access token
    const binRes = await fetch(downloadUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!binRes.ok) {
      console.error(`Failed to download binary from Meta lookaside: [${binRes.status}]`);
      return { publicUrl: null, buffer: null, mimeType };
    }

    const arrayBuffer = await binRes.arrayBuffer();
    const uint8Array = new Uint8Array(arrayBuffer);

    // 3. Resolve file extension
    let ext = "";
    if (originalFilename && originalFilename.includes(".")) {
      ext = "." + originalFilename.split(".").pop();
    } else {
      const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
      const mimeMap: Record<string, string> = {
        "image/jpeg": ".jpg",
        "image/jpg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "audio/ogg": ".ogg",
        "audio/ogg; codecs=opus": ".ogg",
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/amr": ".amr",
        "audio/m4a": ".m4a",
        "audio/aac": ".aac",
        "audio/wav": ".wav",
        "video/mp4": ".mp4",
        "video/3gpp": ".3gp",
        "video/quicktime": ".mov",
        "application/pdf": ".pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
      };
      ext = mimeMap[cleanMime] || ".bin";
    }

    const fileName = `${Date.now()}_${mediaId.slice(-8)}${ext}`;
    const filePath = `whatsapp/${fileName}`;

    // 4. Ensure bucket
    const bucketName = await ensureChatMediaBucket(supabase);

    // 5. Upload to Supabase Storage
    const { error: uploadErr } = await supabase.storage
      .from(bucketName)
      .upload(filePath, uint8Array, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadErr) {
      console.error(`Failed uploading media to bucket ${bucketName}:`, uploadErr);
      if (bucketName !== "media") {
        const { error: fbErr } = await supabase.storage
          .from("media")
          .upload(filePath, uint8Array, {
            contentType: mimeType,
            upsert: true,
          });
        if (!fbErr) {
          const { data: pubData } = supabase.storage.from("media").getPublicUrl(filePath);
          return { publicUrl: pubData.publicUrl, buffer: uint8Array, mimeType };
        }
      }
      return { publicUrl: null, buffer: uint8Array, mimeType };
    }

    const { data: pubData } = supabase.storage.from(bucketName).getPublicUrl(filePath);
    return {
      publicUrl: pubData.publicUrl,
      buffer: uint8Array,
      mimeType,
    };
  } catch (err) {
    console.error("downloadAndStoreMetaMedia error:", err);
    return { publicUrl: null, buffer: null, mimeType: fallbackMimeType || "" };
  }
}

// Transcribe audio / voice note using OpenAI Whisper API
async function transcribeAudioWithWhisper(
  audioBuffer: Uint8Array | null,
  mimeType: string,
  apiKey: string
): Promise<string | null> {
  if (!apiKey || !audioBuffer || audioBuffer.length === 0) return null;
  try {
    const cleanMime = mimeType.split(";")[0].trim() || "audio/ogg";
    let ext = "ogg";
    if (cleanMime.includes("mp4") || cleanMime.includes("m4a")) ext = "m4a";
    else if (cleanMime.includes("mp3") || cleanMime.includes("mpeg")) ext = "mp3";
    else if (cleanMime.includes("wav")) ext = "wav";

    const formData = new FormData();
    const audioBlob = new Blob([new Uint8Array(audioBuffer)], { type: cleanMime });
    formData.append("file", audioBlob, `voice_note.${ext}`);
    formData.append("model", "whisper-1");
    formData.append("prompt", "Real estate inquiry, property details, site visit, customer voice note.");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("Whisper transcription failed:", res.status, errText);
      return null;
    }

    const result = await res.json();
    return result.text?.trim() || null;
  } catch (err) {
    console.error("Error calling Whisper API:", err);
    return null;
  }
}

// Analyze image and extract text/OCR using OpenAI Vision (gpt-4o-mini)
async function analyzeImageWithVision(
  imageUrl: string | null,
  imageBuffer: Uint8Array | null,
  mimeType: string,
  caption: string | undefined,
  apiKey: string
): Promise<string | null> {
  if (!apiKey || (!imageUrl && !imageBuffer)) return null;
  try {
    const cleanMime = mimeType.split(";")[0].trim() || "image/jpeg";
    let imagePayloadUrl = imageUrl;

    // Use base64 data URL for fast direct ingestion if image is under 4MB
    if (imageBuffer && imageBuffer.length > 0 && imageBuffer.length < 4 * 1024 * 1024) {
      try {
        const base64 = bufferToBase64(imageBuffer);
        imagePayloadUrl = `data:${cleanMime};base64,${base64}`;
      } catch (e) {
        console.warn("Base64 conversion failed, falling back to public URL", e);
      }
    }

    if (!imagePayloadUrl) return null;

    const userPrompt = caption
      ? `A WhatsApp client sent this image with caption: "${caption}". Please extract all visible text (OCR) and summarize what the image is (e.g., payment receipt, property photo, floor plan, cheque, ID card, document, screenshot). Keep your summary clear, accurate, and concise (1-3 sentences max).`
      : `A WhatsApp client sent this image. Please extract all visible text (OCR) and summarize what the image is (e.g., payment receipt, property photo, floor plan, cheque, ID card, document, screenshot). Keep your summary clear, accurate, and concise (1-3 sentences max).`;

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        max_tokens: 300,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are an AI assistant for a real estate CRM. When an image is received via WhatsApp, analyze it carefully. Extract any legible text (OCR). Summarize what the image is (e.g., payment receipt, property photo, floor plan, identity proof, site photo, cheque, screenshot) and highlight key details like amounts, names, addresses, or specifications concisely.",
          },
          {
            role: "user",
            content: [
              { type: "text", text: userPrompt },
              {
                type: "image_url",
                image_url: { url: imagePayloadUrl, detail: "auto" },
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("OpenAI Vision failed:", res.status, errText);
      return null;
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) {
    console.error("Error calling OpenAI Vision API:", err);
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

    console.warn("Meta webhook verification failed");
    return new Response("Forbidden", { status: 403 });
  }

  // 2. Incoming Meta Webhook Event (POST)
  if (req.method === "POST") {
    try {
      const rawBody = await req.arrayBuffer();
      const secret = Deno.env.get("LIVMORE_META_APP_SECRET");
      if (secret) {
        const signed = /^sha256=([a-f0-9]{64})$/i.exec(req.headers.get("x-hub-signature-256") || "");
        const signature = signed && Uint8Array.from(signed[1].match(/../g)!, value => Number.parseInt(value, 16));
        const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
        if (!signature || !await crypto.subtle.verify("HMAC", key, signature, rawBody)) {
          return new Response("Invalid webhook signature", { status: 403 });
        }
      }
      const payload = JSON.parse(new TextDecoder().decode(rawBody));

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

      const incomingMessages = Array.isArray(value.messages) ? value.messages : [];
      if (!incomingMessages.length) {
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const background: Promise<unknown>[] = [];
      const runInBackground = (task: Promise<unknown>) => {
        const runtime = (globalThis as typeof globalThis & {
          EdgeRuntime?: { waitUntil(task: Promise<unknown>): void };
        }).EdgeRuntime;
        if (runtime?.waitUntil) runtime.waitUntil(task);
        else background.push(task);
      };

      const automationSettings = supabase.from("automation_settings")
        .select("outbound_webhook_url, is_outbound_enabled").limit(1).maybeSingle();
      const routing = Promise.resolve(automationSettings);
      const { data: metaConfig } = await supabase
        .from("meta_settings")
        .select("access_token, phone_number_id")
        .limit(1)
        .maybeSingle();
      const metaAccessToken = metaConfig?.access_token;
      const senderId = metaConfig?.phone_number_id;
      const sendReceipt = async (messageId: string, typing = false) => {
        if (!metaAccessToken || !/^\d+$/.test(senderId || "") ||
            (value.metadata?.phone_number_id && value.metadata.phone_number_id !== senderId) ||
            !/^wamid\.[A-Za-z0-9_+\/=.-]+$/.test(messageId)) return;

        try {
          const response = await fetch(`https://graph.facebook.com/v25.0/${senderId}/messages`, {
            method: "POST",
            headers: { Authorization: `Bearer ${metaAccessToken}`, "Content-Type": "application/json" },
            signal: AbortSignal.timeout(3000),
            body: JSON.stringify({
              messaging_product: "whatsapp",
              status: "read",
              message_id: messageId,
              ...(typing ? { typing_indicator: { type: "text" } } : {}),
            }),
          });
          if (!response.ok) console.warn("WhatsApp read/typing request failed", response.status);
        } catch {
          console.warn("WhatsApp read/typing request did not complete");
        }
      };
      for (const msg of incomingMessages) runInBackground(sendReceipt(msg.id));

      let openaiApiKey = Deno.env.get("OPENAI_API_KEY") || "";
      if (!openaiApiKey && incomingMessages.some((msg: { type?: string }) => msg.type === "image" || msg.type === "audio")) {
        const { data: elSettings } = await supabase
          .from("elevenlabs_settings")
          .select("openai_api_key")
          .limit(1)
          .maybeSingle();
        openaiApiKey = elSettings?.openai_api_key?.trim() || "";
      }

      // Handle incoming messages
      {
        for (const msg of incomingMessages) {
          const fromPhone = msg.from; // e.g. "919876543210"
          const wamid = msg.id;
          const contactProfile = value.contacts?.find((c: { wa_id: string }) => c.wa_id === fromPhone);
          const rawProfileName = contactProfile?.profile?.name?.trim() || null;

          const isGenericName = (s?: string | null): boolean => {
            if (!s) return true;
            const l = s.trim().toLowerCase();
            return (
              l.startsWith("lead ") ||
              l.startsWith("lead -") ||
              l.startsWith("lead-") ||
              l.startsWith("whatsapp user") ||
              l === "customer" ||
              l === "user" ||
              /^\+?\d{7,15}$/.test(l.replace(/[\s-]/g, ""))
            );
          };

          // 1. Check existing contact first so we preserve customer name from instant form if profile name is missing
          const { data: existingContact } = await supabase
            .from("contacts")
            .select("id, name, phone_number")
            .eq("phone_number", fromPhone)
            .maybeSingle();

          let contactName = existingContact?.name;
          if (rawProfileName) {
            contactName = rawProfileName;
          } else if (!contactName || isGenericName(contactName)) {
            contactName = `WhatsApp User (${fromPhone})`;
          }

          // Upsert Contact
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
          const isUnsupported = msg.type === "unsupported";
          let body = "";
          let mediaUrl: string | null = null;
          let mediaType: string | null = null;
          let messageType = msg.type || "text";
          let audioTranscript: string | null = null;
          let imageAnalysis: string | null = null;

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
            messageType = "image";
            mediaType = msg.image?.mime_type || "image/jpeg";
            const caption = msg.image?.caption?.trim();

            if (msg.image?.id && metaAccessToken) {
              const stored = await downloadAndStoreMetaMedia(
                supabase,
                msg.image.id,
                metaAccessToken,
                mediaType ?? undefined
              );
              mediaUrl = stored.publicUrl;
              if (stored.mimeType) mediaType = stored.mimeType;

              // Send to OpenAI Vision for OCR and description
              if (openaiApiKey && (stored.buffer || stored.publicUrl)) {
                imageAnalysis = await analyzeImageWithVision(
                  stored.publicUrl,
                  stored.buffer,
                  mediaType || "image/jpeg",
                  caption,
                  openaiApiKey
                );
              }
            }

            if (imageAnalysis) {
              body = caption
                ? `${caption}\n\n📷 [Image Analysis]: ${imageAnalysis}`
                : `📷 [Image Analysis]: ${imageAnalysis}`;
            } else {
              body = caption || "📷 [Image]";
            }
          } else if (msg.type === "video") {
            messageType = "video";
            mediaType = msg.video?.mime_type || "video/mp4";
            const caption = msg.video?.caption?.trim();

            if (msg.video?.id && metaAccessToken) {
              const stored = await downloadAndStoreMetaMedia(
                supabase,
                msg.video.id,
                metaAccessToken,
                mediaType ?? undefined
              );
              mediaUrl = stored.publicUrl;
              if (stored.mimeType) mediaType = stored.mimeType;
            }

            body = caption ? `${caption} (🎥 Video)` : "🎥 [Video]";
          } else if (msg.type === "audio") {
            messageType = "audio";
            mediaType = msg.audio?.mime_type || "audio/ogg";
            const isVoice = !!msg.audio?.voice;

            if (msg.audio?.id && metaAccessToken) {
              const stored = await downloadAndStoreMetaMedia(
                supabase,
                msg.audio.id,
                metaAccessToken,
                mediaType ?? undefined
              );
              mediaUrl = stored.publicUrl;
              if (stored.mimeType) mediaType = stored.mimeType;

              // Transcribe voice note using OpenAI Whisper
              if (openaiApiKey && stored.buffer) {
                audioTranscript = await transcribeAudioWithWhisper(
                  stored.buffer,
                  mediaType || "audio/ogg",
                  openaiApiKey
                );
              }
            }

            if (audioTranscript) {
              body = `🎤 [Voice Note]: "${audioTranscript}"`;
            } else {
              body = isVoice ? "🎤 [Voice Note]" : "🎵 [Audio Message]";
            }
          } else if (msg.type === "document") {
            messageType = "document";
            mediaType = msg.document?.mime_type || "application/pdf";
            const docFilename = msg.document?.filename || "document.pdf";
            const caption = msg.document?.caption?.trim();

            if (msg.document?.id && metaAccessToken) {
              const stored = await downloadAndStoreMetaMedia(
                supabase,
                msg.document.id,
                metaAccessToken,
                mediaType ?? undefined,
                docFilename
              );
              mediaUrl = stored.publicUrl;
              if (stored.mimeType) mediaType = stored.mimeType;
            }

            body = caption ? `${caption} (📄 ${docFilename})` : `📄 [Document] ${docFilename}`;
          } else if (msg.type === "sticker") {
            messageType = "sticker";
            mediaType = msg.sticker?.mime_type || "image/webp";

            if (msg.sticker?.id && metaAccessToken) {
              const stored = await downloadAndStoreMetaMedia(
                supabase,
                msg.sticker.id,
                metaAccessToken,
                mediaType ?? undefined
              );
              mediaUrl = stored.publicUrl;
              if (stored.mimeType) mediaType = stored.mimeType;
            }

            body = "🏷️ [Sticker]";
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
          } else if (isUnsupported) {
            body = "⚠️ [Unsupported WhatsApp Message: View-once media, live location, poll, or forwarded format not supported by WhatsApp Business API]";
            messageType = "text";
          } else {
            body = `[${msg.type || "Message"}]`;
            messageType = ALLOWED_DB_MESSAGE_TYPES.has(msg.type) ? msg.type : "text";
          }

          // Strict fallback: ensure messageType matches database constraint
          if (!ALLOWED_DB_MESSAGE_TYPES.has(messageType)) {
            messageType = "text";
          }

          // Check if an unsupported explanation was already dispatched in the last 24h to avoid repetitive loops
          let skipAiForwarding = false;
          if (isUnsupported) {
            try {
              const { data: recentOutbound } = await supabase
                .from("messages")
                .select("id, body, created_at")
                .eq("contact_id", contact.id)
                .eq("direction", "outbound")
                .order("created_at", { ascending: false })
                .limit(5);

              if (recentOutbound && recentOutbound.length > 0) {
                const nowMs = Date.now();
                const hasRecentNotice = recentOutbound.some((m: any) => {
                  const b = (m.body || "").toLowerCase();
                  const isExplanation =
                    b.includes("unable to view") ||
                    b.includes("unsupported") ||
                    b.includes("resend it as text");
                  if (!isExplanation) return false;
                  const ageHours = (nowMs - new Date(m.created_at).getTime()) / (1000 * 60 * 60);
                  return ageHours < 24;
                });

                if (hasRecentNotice) {
                  console.log(`[meta-webhook] Skipping AI response for contact ${contact.phone_number} (unsupported explanation already sent in last 24h)`);
                  skipAiForwarding = true;
                }
              }
            } catch (checkErr) {
              console.error("[meta-webhook] Error checking recent outbound messages:", checkErr);
            }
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
            raw_payload: {
              ...msg,
              media_url: mediaUrl,
              transcript: audioTranscript || undefined,
              ai_analysis: imageAnalysis || undefined,
            },
            status: "delivered",
          });

          const optedOut = /^(?:stop|unsubscribe|opt[ -]?out|stop messaging me|please stop messaging me|do not contact me|don't contact me|stop sending messages)[.!\s]*$/i.test(body.trim());
          const timestamp = Number(msg.timestamp);
          if (secret && Number.isFinite(timestamp) && timestamp > 0) {
            const { error } = await supabase.rpc("livmore_record_inbound", {
              p_contact_id: contact.id,
              p_received_at: new Date(timestamp * 1000).toISOString(),
              p_opted_out: optedOut,
            });
            if (error) console.error("Failed to persist a verified WhatsApp message", error.code);
          }
          if (optedOut) {
            if (!secret) {
              const { error } = await supabase.from("livmore_whatsapp_opt_outs")
                .upsert({ contact_id: contact.id }, { onConflict: "contact_id", ignoreDuplicates: true });
              if (error) console.error("Failed to record a WhatsApp opt-out", error.code);
            }
            const { error: contactError } = await supabase.from("contacts").update({
              custom_variables: { ...contact.custom_variables, whatsapp_permission: "opted_out" },
            }).eq("id", contact.id);
            if (contactError) console.error("Failed to reflect WhatsApp opt-out in CRM");
          }
          const { data: salesRecipient } = await supabase.from("livmore_requirement_whatsapp_recipients")
            .select("phone").eq("phone", fromPhone).maybeSingle();
          if (salesRecipient) continue;

          // 4. Lead Creation or Profile Name Sync in CRM
          const { data: existingLead } = await supabase
            .from("crm_leads")
            .select("id, title, custom_variables")
            .eq("contact_id", contact.id)
            .maybeSingle();

          let leadId = existingLead?.id;

          const waNameParts = (rawProfileName || contactName || "").split(/\s+/).filter(Boolean);
          const waFirstName = waNameParts[0] || (rawProfileName || "Customer");
          const waLastName = waNameParts.length > 1 ? waNameParts.slice(1).join(" ") : "";

          if (existingLead) {
            // If Meta provided a real WhatsApp profile name, sync full_name, first_name, and last_name into CRM
            if (rawProfileName) {
              const curVars = (existingLead.custom_variables && typeof existingLead.custom_variables === "object")
                ? { ...existingLead.custom_variables }
                : {};

              curVars.full_name = rawProfileName;
              curVars.first_name = waFirstName;
              curVars.last_name = waLastName;

              const leadUpdates: Record<string, unknown> = {
                custom_variables: curVars,
                updated_at: new Date().toISOString(),
              };

              // If lead title is generic, update it to customer's actual profile name
              if (isGenericName(existingLead.title)) {
                leadUpdates.title = rawProfileName;
              }

              await supabase
                .from("crm_leads")
                .update(leadUpdates)
                .eq("id", existingLead.id);
            }
          } else {
            const { data: newLeadStage } = await supabase
              .from("crm_stages")
              .select("id")
              .eq("slug", "new-lead")
              .maybeSingle();

            const leadTitle = rawProfileName || contactName;
            const initVars: Record<string, unknown> = {
              source: "WhatsApp Incoming",
            };
            if (rawProfileName) {
              initVars.full_name = rawProfileName;
              initVars.first_name = waFirstName;
              initVars.last_name = waLastName;
            }

            const { data: createdLead } = await supabase
              .from("crm_leads")
              .insert({
                contact_id: contact.id,
                stage_id: newLeadStage?.id || null,
                title: leadTitle,
                priority: "medium",
                custom_variables: initVars,
              })
              .select("id")
              .single();

            leadId = createdLead?.id;
          }

          // 5. Asynchronously forward to external n8n / automation webhook (ONLY if AI mode is active and not rate-limited)
          if (optedOut || contact.custom_variables?.whatsapp_permission === "opted_out") {
            continue;
          } else if (convAgentMode === "human") {
            console.log(`[Human Mode Active] Skipping outbound webhook dispatch for contact ${contact.id} (${fromPhone})`);
          } else if (skipAiForwarding) {
            console.log(`[Rate Limited] Skipping outbound webhook dispatch for contact ${contact.id} (${fromPhone}) - explanation already sent recently`);
          } else {
            const { data: autoSettings } = await routing;

            if (autoSettings?.is_outbound_enabled && autoSettings?.outbound_webhook_url) {
                runInBackground(sendReceipt(wamid, true));
                runInBackground(fetch(autoSettings.outbound_webhook_url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  signal: AbortSignal.timeout(60000),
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
                      media_url: mediaUrl,
                      media_type: mediaType,
                      transcript: audioTranscript || null,
                      ai_analysis: imageAnalysis || null,
                      timestamp: msg.timestamp,
                      is_unsupported: isUnsupported,
                    },
                  }),
                }).then(response => {
                  if (!response.ok) console.error("n8n rejected the WhatsApp webhook", response.status);
                }).catch(() => console.error("WhatsApp webhook forwarding did not complete")));
            }
          }
        }
      }

      await Promise.allSettled(background);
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
