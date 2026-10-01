import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, elevenlabs-signature, *",
};

// Helper: Robust Datetime Parser with Asia/Kolkata (IST, UTC+05:30) default timezone
function parseDateToIso(val: unknown, defaultTzOffset = "+05:30"): string | null {
  if (val === null || val === undefined) return null;

  if (typeof val === "number" || (/^\d{10,13}$/).test(String(val).trim())) {
    const num = Number(val);
    const ms = num < 10000000000 ? num * 1000 : num;
    const d = new Date(ms);
    return !isNaN(d.getTime()) ? d.toISOString() : null;
  }

  const str = String(val).trim();
  if (!str) return null;

  const hasTimezone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(str);
  if (hasTimezone) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  let normalized = str.replace(/\s+/, "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) {
    normalized += ":00";
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(normalized)) {
    const withOffset = normalized + defaultTzOffset;
    const dWithOffset = new Date(withOffset);
    if (!isNaN(dWithOffset.getTime())) {
      return dWithOffset.toISOString();
    }
  }

  const fallback = new Date(str);
  return !isNaN(fallback.getTime()) ? fallback.toISOString() : null;
}

// Helper: Detect affirmative responses for brochure requests
function isAffirmativeBrochureRequest(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (!val) return false;
  const s = String(val).trim().toLowerCase();
  return (
    s === "yes" ||
    s === "y" ||
    s === "yes, yes" ||
    s === "yes yes" ||
    s === "sent" ||
    s === "send" ||
    s === "true" ||
    s === "1" ||
    s.startsWith("yes") ||
    s.startsWith("sent") ||
    s.includes("send brochure") ||
    s.includes("presentation") ||
    s.includes("sent")
  );
}

// Helper: Parse site visit datetime (e.g. "2026-10-04 12:00:00") into Indian 12-hour format
// Returns { date: "04 Oct 2026", time: "12:00 PM" }
function parseSiteVisitDateTime(val: unknown): { date: string; time: string } | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // 1. If string has UTC 'Z' or timezone offset (+05:30, -04:00, etc.), convert using Asia/Kolkata timezone
  const hasTimezone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(str);
  if (hasTimezone) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        const parts = new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }).formatToParts(d);

        let dd = "";
        let mmm = "";
        let yyyy = "";
        let hh = "";
        let mm = "";
        let dayPeriod = "PM";

        for (const p of parts) {
          if (p.type === "day") dd = p.value.padStart(2, "0");
          else if (p.type === "month") mmm = p.value;
          else if (p.type === "year") yyyy = p.value;
          else if (p.type === "hour") hh = p.value.padStart(2, "0");
          else if (p.type === "minute") mm = p.value.padStart(2, "0");
          else if (p.type === "dayPeriod") dayPeriod = p.value.toUpperCase();
        }

        if (dd && mmm && yyyy) {
          return {
            date: `${dd} ${mmm} ${yyyy}`,
            time: `${hh || "12"}:${mm || "00"} ${dayPeriod}`,
          };
        }
      } catch {}
    }
  }

  // 2. Matches local string "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DDTHH:mm:ss" without timezone offset
  const isoLocalRegex = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*(am|pm|AM|PM))?/;
  const m = str.match(isoLocalRegex);
  if (m) {
    const year = parseInt(m[1], 10);
    const monthIdx = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    let hour = m[4] !== undefined ? parseInt(m[4], 10) : 12;
    const minute = m[5] !== undefined ? parseInt(m[5], 10) : 0;
    const ampm = m[7] ? m[7].toUpperCase() : null;

    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      const dd = String(day).padStart(2, "0");
      const mmm = months[monthIdx];
      const yyyy = String(year);
      const dateFormatted = `${dd} ${mmm} ${yyyy}`;

      let period = "PM";
      if (ampm) {
        period = ampm;
        if (ampm === "AM" && hour === 12) hour = 0;
        if (ampm === "PM" && hour < 12) hour += 12;
      } else {
        period = hour >= 12 ? "PM" : "AM";
      }

      const h12 = hour % 12 === 0 ? 12 : hour % 12;
      const hh = String(h12).padStart(2, "0");
      const mm = String(minute).padStart(2, "0");
      const timeFormatted = `${hh}:${mm} ${period}`;

      return { date: dateFormatted, time: timeFormatted };
    }
  }

  // 3. Fallback to JavaScript Date (using Asia/Kolkata timezone)
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).formatToParts(d);

      let dd = "";
      let mmm = "";
      let yyyy = "";
      let hh = "";
      let mm = "";
      let dayPeriod = "PM";

      for (const p of parts) {
        if (p.type === "day") dd = p.value.padStart(2, "0");
        else if (p.type === "month") mmm = p.value;
        else if (p.type === "year") yyyy = p.value;
        else if (p.type === "hour") hh = p.value.padStart(2, "0");
        else if (p.type === "minute") mm = p.value.padStart(2, "0");
        else if (p.type === "dayPeriod") dayPeriod = p.value.toUpperCase();
      }

      if (dd && mmm && yyyy) {
        return {
          date: `${dd} ${mmm} ${yyyy}`,
          time: `${hh || "12"}:${mm || "00"} ${dayPeriod}`,
        };
      }
    } catch {}
  }

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  if (req.method === "POST") {
    try {
      let rawBody: any;
      try {
        rawBody = await req.json();
      } catch {
        rawBody = {};
      }

      console.log("ElevenLabs Webhook received raw event:", JSON.stringify(rawBody).slice(0, 500));

      // 1. Support direct webhook payload or array-wrapped payload (e.g. from n8n / proxies: [{ body: ... }])
      const item = Array.isArray(rawBody) ? (rawBody[0]?.body || rawBody[0]) : (rawBody.body || rawBody);
      const data = item.data || item;
      const metadata = data.metadata || {};
      const analysis = data.analysis || {};
      const dynamicVars = data.conversation_initiation_client_data?.dynamic_variables || metadata.dynamic_variables || {};

      // 2. Extract conversation_id and eventType
      const eventType = String(item.type || rawBody.type || "").trim();
      const conversationId = data.conversation_id || 
                             item.conversation_id || 
                             dynamicVars.system__conversation_id || 
                             metadata.phone_call?.call_id || 
                             data.id;

      console.log(`Processing ElevenLabs Webhook [type=${eventType || "transcription"}] for Conversation ID: ${conversationId}`);

      // IMPORTANT: ElevenLabs sends 'post_call_audio' (containing only base64 full_audio and no transcript/duration)
      // 1-2 seconds BEFORE 'post_call_transcription'. Handle 'post_call_audio' solely by saving the audio file,
      // and NEVER treat it as a 0-second failed call or trigger the Follow-up Agent prematurely!
      if (eventType === "post_call_audio" || (data.full_audio && !data.transcript && !data.analysis && !metadata.call_duration_secs)) {
        let audioUrl: string | null = null;
        if (conversationId && data.full_audio) {
          try {
            const binaryStr = atob(data.full_audio);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }
            const fileName = `${conversationId}.mp3`;
            await supabase.storage
              .from("call-recordings")
              .upload(fileName, bytes.buffer, { contentType: "audio/mpeg", upsert: true });
            const { data: pub } = supabase.storage.from("call-recordings").getPublicUrl(fileName);
            audioUrl = pub.publicUrl;
            await supabase
              .from("call_logs")
              .update({ recording_url: audioUrl })
              .eq("elevenlabs_conversation_id", conversationId);
          } catch (audErr) {
            console.warn("Error saving base64 post_call_audio:", audErr);
          }
        }
        return new Response(
          JSON.stringify({
            success: true,
            event: "post_call_audio_saved",
            conversation_id: conversationId,
            recording_url: audioUrl,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // 3. Extract phone numbers
      let toNumber = metadata.phone_call?.external_number || 
                     metadata.to_number || 
                     data.user_id || 
                     dynamicVars.system__called_number || 
                     dynamicVars.phone_number || 
                     "";

      const agentNumber = metadata.phone_call?.agent_number || 
                          dynamicVars.system__caller_id || 
                          "";

      // 4. Extract transcript first so we can verify whether customer answered
      const rawTranscript = data.transcript || item.transcript || [];
      const transcript = Array.isArray(rawTranscript)
        ? rawTranscript.map((turn: any) => ({
            role: turn.role,
            message: turn.message,
            time: turn.time_in_call_secs ?? turn.time ?? 0,
          }))
        : [];
      const hasUserSpeech = transcript.some(
        (turn: any) => turn.role === "user" && turn.message && String(turn.message).trim().length > 0
      );

      // 5. Extract call duration and accurate status ('completed' vs 'failed')
      const durationSecs = metadata.call_duration_secs || data.call_duration_secs || 0;
      const isCallFailed =
        eventType === "call_initiation_failure" ||
        data.status === "failed" ||
        data.status === "error" ||
        analysis.call_successful === "failure" ||
        (durationSecs === 0 && !hasUserSpeech);
      const status = isCallFailed ? "failed" : "completed";

      // 6. Extract call summaries & outcome title
      const summaryTitle = analysis.call_summary_title || "";
      const transcriptSummary = analysis.transcript_summary || analysis.call_summary || "";
      const summary = transcriptSummary || 
                      summaryTitle || 
                      (transcript.length > 0
                        ? `Voice conversation ${status} (${durationSecs}s)`
                        : (isCallFailed ? "Call failed or was not answered by the customer." : "Call concluded."));

      // 7. Extract structured data collection results (flatten { value, rationale } -> value)
      const dataCollection = analysis.data_collection_results || {};
      const extractedDataPoints: Record<string, any> = {};

      if (dataCollection && typeof dataCollection === "object") {
        for (const [key, item] of Object.entries(dataCollection)) {
          if (!key || key === "first_inquiry") continue;
          const val = (item && typeof item === "object" && "value" in item) 
            ? (item as any).value 
            : item;
          if (val !== null && val !== undefined && String(val).trim() !== "" && String(val).trim().toLowerCase() !== "null") {
            const cleanVal = typeof val === "string" ? val.trim() : val;
            const normKey = key.trim().toLowerCase().replace(/[\s-]+/g, "_");
            extractedDataPoints[normKey] = cleanVal;
            if (normKey !== key) {
              extractedDataPoints[key] = cleanVal;
            }
          }
        }
      }

      console.log(`Extracted Data Points from Call:`, JSON.stringify(extractedDataPoints));

      // 8. Match existing call_log by conversation_id or phone number
      let callLogId: string | null = null;
      let leadId: string | null = null;
      let contactId: string | null = null;
      let existingCallAnalysis: Record<string, any> = {};

      if (conversationId) {
        const { data: existingLog } = await supabase
          .from("call_logs")
          .select("id, lead_id, contact_id, to_number, analysis")
          .eq("elevenlabs_conversation_id", conversationId)
          .maybeSingle();

        if (existingLog) {
          callLogId = existingLog.id;
          leadId = existingLog.lead_id;
          contactId = existingLog.contact_id;
          if (!toNumber && existingLog.to_number) {
            toNumber = existingLog.to_number;
          }
          if (existingLog.analysis && typeof existingLog.analysis === "object") {
            existingCallAnalysis = existingLog.analysis;
          }
          // If we already processed post_call_transcription for this conversationId, return 200 immediately (prevents ElevenLabs webhook retry duplicates)
          if (
            existingCallAnalysis.post_call_processed === true ||
            existingCallAnalysis.followup_webhook_triggered === true
          ) {
            return new Response(
              JSON.stringify({
                success: true,
                skipped_duplicate_webhook: true,
                conversation_id: conversationId,
                call_log_id: callLogId,
              }),
              { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

      // Fallback: match by phone number if contact/lead not found
      if (!leadId && toNumber) {
        const cleanPhone = toNumber.replace(/\D/g, "");
        const { data: contact } = await supabase
          .from("contacts")
          .select("id")
          .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${cleanPhone.slice(-10)}%`)
          .maybeSingle();

        if (contact) {
          contactId = contact.id;
          const { data: lead } = await supabase
            .from("crm_leads")
            .select("id")
            .eq("contact_id", contact.id)
            .maybeSingle();
          leadId = lead?.id;
        }
      }

      // If still no call_log matched, check for the latest in-progress call to this number
      if (!callLogId && toNumber) {
        const cleanPhone = toNumber.replace(/\D/g, "");
        const { data: recentLog } = await supabase
          .from("call_logs")
          .select("id, lead_id, contact_id")
          .or(`to_number.eq.${toNumber},to_number.ilike.%${cleanPhone.slice(-10)}%`)
          .eq("status", "in-progress")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (recentLog) {
          callLogId = recentLog.id;
          leadId = leadId || recentLog.lead_id;
          contactId = contactId || recentLog.contact_id;
        }
      }

      // 9. Fetch Call Recording Audio from ElevenLabs API & Store in Supabase
      let recordingUrl: string | null = null;

      if (conversationId && (data.has_audio || data.has_user_audio || data.has_response_audio || item.type === "post_call_transcription")) {
        const { data: elSettings } = await supabase
          .from("elevenlabs_settings")
          .select("api_key")
          .limit(1)
          .maybeSingle();

        if (elSettings?.api_key) {
          try {
            console.log(`Requesting audio recording from ElevenLabs for ${conversationId}...`);
            const audioRes = await fetch(
              `https://api.elevenlabs.io/v1/convai/conversations/${conversationId}/audio`,
              {
                headers: {
                  "xi-api-key": elSettings.api_key,
                  "Accept": "audio/mpeg",
                },
              }
            );

            if (audioRes.ok) {
              const audioBuffer = await audioRes.arrayBuffer();

              // Ensure Supabase Storage bucket 'call-recordings' exists
              try {
                const { data: buckets } = await supabase.storage.listBuckets();
                if (!buckets?.some((b: any) => b.name === "call-recordings")) {
                  await supabase.storage.createBucket("call-recordings", { public: true });
                }
              } catch (bErr) {
                console.warn("Storage bucket check:", bErr);
              }

              // Upload audio file
              const fileName = `${conversationId}.mp3`;
              const { error: uploadErr } = await supabase.storage
                .from("call-recordings")
                .upload(fileName, audioBuffer, {
                  contentType: "audio/mpeg",
                  upsert: true,
                });

              if (!uploadErr) {
                const { data: publicUrlData } = supabase.storage
                  .from("call-recordings")
                  .getPublicUrl(fileName);
                recordingUrl = publicUrlData.publicUrl;
                console.log(`Audio recording successfully saved to Supabase Storage: ${recordingUrl}`);
              } else {
                console.warn("Storage upload error, defaulting to proxy streaming URL:", uploadErr);
                recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
              }
            } else {
              console.warn("ElevenLabs audio API returned status:", audioRes.status);
              recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
            }
          } catch (audioErr) {
            console.error("Error retrieving audio from ElevenLabs:", audioErr);
            recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
          }
        } else {
          recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
        }
      }

      // 10. Prepare comprehensive analysis object for call_logs
      const analysisToStore = {
        ...existingCallAnalysis,
        ...analysis,
        post_call_processed: true,
        summary_title: summaryTitle,
        data_collection_results: dataCollection,
        extracted_variables: extractedDataPoints,
        sentiment_analysis: analysis.sentiment_analysis || null,
        cost_fiat: metadata.cost_fiat || null,
        termination_reason: metadata.termination_reason || null,
        agent_id: data.agent_id || null,
        agent_name: data.agent_name || null,
        agent_number: agentNumber || null,
      };

      // 11. Update or Insert call_logs
      if (callLogId) {
        await supabase
          .from("call_logs")
          .update({
            elevenlabs_conversation_id: conversationId,
            status: status,
            duration_seconds: durationSecs,
            transcript: transcript,
            summary: summary,
            analysis: analysisToStore,
            recording_url: recordingUrl,
            call_ended_at: new Date().toISOString(),
          })
          .eq("id", callLogId);
        console.log(`Updated existing call_log ID: ${callLogId}`);
      } else {
        const { data: newLog } = await supabase
          .from("call_logs")
          .insert({
            lead_id: leadId || null,
            contact_id: contactId || null,
            elevenlabs_conversation_id: conversationId,
            to_number: toNumber || "Unknown",
            status: status,
            duration_seconds: durationSecs,
            transcript: transcript,
            summary: summary,
            analysis: analysisToStore,
            recording_url: recordingUrl,
            call_ended_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        callLogId = newLog?.id || null;
        console.log(`Inserted new call_log ID: ${callLogId}`);
      }

      // 12. Update CRM Lead with Call Status & Extracted Data Points
      if (leadId) {
        const leadUpdates: Record<string, any> = {
          call_status: status,
          updated_at: new Date().toISOString(),
        };

        // A. Handle Scheduled Follow-up Call (preferred_call_time / preffered_call_time)
        const rawCallTime = extractedDataPoints.preffered_call_time || 
                            extractedDataPoints.preferred_call_time || 
                            extractedDataPoints.call_preferred_time || 
                            extractedDataPoints.next_call_time || 
                            extractedDataPoints.call_time;
        if (rawCallTime) {
          const parsedIso = parseDateToIso(rawCallTime);
          const isGenuineFutureSchedule = parsedIso && new Date(parsedIso).getTime() > Date.now() + 2 * 60 * 1000;
          if (isGenuineFutureSchedule) {
            leadUpdates.preferred_call_time = parsedIso;
            leadUpdates.call_status = "pending"; // Arms the FUTURE scheduled call!
            extractedDataPoints.preferred_call_time = parsedIso;
            extractedDataPoints.call_preferred_time = parsedIso;
            delete extractedDataPoints.preffered_call_time;

            // Create CRM Task for the scheduled call
            await supabase.from("crm_tasks").insert({
              lead_id: leadId,
              title: "AI Call: Scheduled Follow-up (ElevenLabs Voice Agent)",
              due_date: parsedIso,
              is_completed: false,
            });
          } else {
            // Past or echoed call time from the call that just ended:
            // Do NOT re-arm to 'pending'. Keep call_status as the final call result ('completed' or 'failed').
            delete extractedDataPoints.preffered_call_time;
          }
        }

        // B. Handle Site Visit (site_visit_time / site_visit_datetime - separate from call!)
        const rawSiteVisit = extractedDataPoints.site_visit_time || 
                             extractedDataPoints.site_visit_datetime || 
                             extractedDataPoints.site_visit;
        if (rawSiteVisit) {
          const parsedSvIso = parseDateToIso(rawSiteVisit) || rawSiteVisit;
          extractedDataPoints.site_visit_time = parsedSvIso;
          extractedDataPoints.site_visit_datetime = parsedSvIso;
          extractedDataPoints.site_visit_scheduled = true;

          const parsedSv = parseSiteVisitDateTime(rawSiteVisit);
          if (parsedSv) {
            extractedDataPoints.site_visit_date = parsedSv.date;
            extractedDataPoints.site_visit_time_12h = parsedSv.time;
            extractedDataPoints.site_visit_slot = parsedSv.time;
            extractedDataPoints.visit_date = parsedSv.date;
            extractedDataPoints.visit_time = parsedSv.time;
          }

          // Create CRM Task for site visit
          await supabase.from("crm_tasks").insert({
            lead_id: leadId,
            title: "Site Visit Scheduled",
            due_date: parsedSvIso,
            is_completed: false,
          });
        }

        // C. Handle Brochure / Sales Presentation Auto-Delivery
        const rawBrochure = extractedDataPoints.brochure ||
                            extractedDataPoints.send_brochure ||
                            extractedDataPoints.brochure_requested ||
                            extractedDataPoints.presentation ||
                            extractedDataPoints.sales_presentation;
        if (rawBrochure && isAffirmativeBrochureRequest(rawBrochure)) {
          const valStr = String(rawBrochure).trim().toLowerCase();
          const brochureSavedVal = valStr.includes("sent") ? "Sent" : "Yes";
          extractedDataPoints.brochure = brochureSavedVal;
          extractedDataPoints.send_brochure = brochureSavedVal;
          const brochurePhone = toNumber || "";
          if (brochurePhone) {
            console.log(`[elevenlabs-webhook] Triggering brochure auto-delivery to ${brochurePhone}...`);
            fetch(`${supabaseUrl}/functions/v1/automation-api`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${supabaseServiceKey}`,
              },
              body: JSON.stringify({
                action: "send_brochure",
                lead_id: leadId || undefined,
                phone: brochurePhone,
                contact_id: contactId || undefined,
              }),
            }).catch((bErr) => {
              console.error("Failed to trigger brochure send from ElevenLabs webhook:", bErr);
            });
          }
        }

        // If lead_stage / stage was extracted from ElevenLabs call, advance CRM pipeline stage
        const rawStageCandidate =
          extractedDataPoints.lead_stage ||
          extractedDataPoints.stage ||
          extractedDataPoints.stage_name ||
          extractedDataPoints.pipeline_stage ||
          extractedDataPoints.conversation_stage ||
          extractedDataPoints.leadStage;

        if (rawStageCandidate && typeof rawStageCandidate === "string" && rawStageCandidate.trim()) {
          const cleanStg = rawStageCandidate.trim();
          const lowerStg = cleanStg.toLowerCase();
          if (!["null", "undefined", "n/a", "none", "nil", "-", "false", "true", "unknown"].includes(lowerStg)) {
            const slugified = lowerStg.replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
            const normAlpha = lowerStg.replace(/[^a-z0-9]/g, "");

            const { data: allStages } = await supabase
              .from("crm_stages")
              .select("id, slug, name, position")
              .order("position", { ascending: true });

            const stageList = allStages || [];

            const stageAliasMap: Record<string, string> = {
              "new": "new",
              "new-lead": "new",
              "new_lead": "new",
              "engaged": "engaged",
              "contacted": "engaged",
              "qualified": "qualified",
              "requirement-identified": "qualified",
              "requirement_identified": "qualified",
              "requirements": "qualified",
              "call-scheduled": "call_scheduled",
              "call_scheduled": "call_scheduled",
              "call-booked": "call_scheduled",
              "call_booked": "call_scheduled",
              "call-completed": "call_completed",
              "call_completed": "call_completed",
              "call-done": "call_completed",
              "call_done": "call_completed",
              "visit-scheduled": "visit_scheduled",
              "visit_scheduled": "visit_scheduled",
              "site-visit-scheduled": "visit_scheduled",
              "site_visit_scheduled": "visit_scheduled",
              "visit-completed": "visit_completed",
              "visit_completed": "visit_completed",
              "site-visit-completed": "visit_completed",
              "site_visit_completed": "visit_completed",
              "negotiation": "negotiation",
              "negotiation-decision": "negotiation",
              "negotiation_decision": "negotiation",
              "decision": "negotiation",
              "hot": "hot",
              "hot-lead": "hot",
              "hot_lead": "hot",
              "converted": "converted",
              "converted-booked": "converted",
              "converted_booked": "converted",
              "booked": "converted",
              "closed-won": "converted",
              "closed_won": "converted",
              "follow-up": "follow_up",
              "follow_up": "follow_up",
              "in-follow-up": "follow_up",
              "in_follow_up": "follow_up",
              "nurture": "follow_up",
              "dormant": "dormant",
              "inactive": "dormant",
              "lost": "lost",
              "lost-not-interested": "lost",
              "lost_not_interested": "lost",
              "not-interested": "lost",
              "not_interested": "lost",
            };

            const canonicalSlug = stageAliasMap[slugified] || stageAliasMap[cleanStg.toLowerCase().replace(/\s+/g, "-")] || stageAliasMap[normAlpha];

            let matchedStage =
              (canonicalSlug
                ? stageList.find(
                    (s: any) =>
                      s.slug?.toLowerCase() === canonicalSlug ||
                      s.slug?.toLowerCase().replace(/[\s_-]+/g, "") === canonicalSlug.replace(/[\s_-]+/g, "")
                  )
                : null) ||
              stageList.find((s: any) => s.slug?.toLowerCase() === slugified || s.slug?.toLowerCase().replace(/_/g, "-") === slugified) ||
              stageList.find((s: any) => s.name?.toLowerCase() === lowerStg) ||
              stageList.find((s: any) => s.name?.toLowerCase().replace(/[^a-z0-9]/g, "") === normAlpha) ||
              (normAlpha.length >= 4
                ? stageList.find((s: any) => {
                    const sNameNorm = (s.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                    const sSlugNorm = (s.slug || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                    return (
                      (sNameNorm && (sNameNorm.includes(normAlpha) || normAlpha.includes(sNameNorm))) ||
                      (sSlugNorm && (sSlugNorm.includes(normAlpha) || normAlpha.includes(sSlugNorm)))
                    );
                  })
                : null);

            if (!matchedStage && cleanStg.length >= 2 && cleanStg.length <= 60 && slugified.length >= 2) {
              const palette = [
                "#3b82f6", "#06b6d4", "#8b5cf6", "#eab308", "#14b8a6",
                "#f97316", "#ec4899", "#6366f1", "#10b981", "#f59e0b",
                "#0ea5e9", "#a855f7", "#22c55e", "#ef4444"
              ];
              const nextPos = stageList.length > 0 ? Math.max(...stageList.map((s: any) => Number(s.position) || 0)) + 1 : 0;
              const displayTitle = cleanStg.includes("_") || cleanStg === cleanStg.toLowerCase()
                ? cleanStg.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
                : cleanStg;

              const { data: createdStage } = await supabase
                .from("crm_stages")
                .insert({
                  name: displayTitle,
                  slug: slugified,
                  position: nextPos,
                  color: palette[nextPos % palette.length],
                })
                .select("id, slug, name")
                .maybeSingle();

              if (createdStage) matchedStage = createdStage;
            }

            if (matchedStage?.id) {
              leadUpdates.stage_id = matchedStage.id;
              extractedDataPoints.lead_stage = matchedStage.name;
            }
          }
        }

        // Merge all extracted data points into custom_variables
        if (Object.keys(extractedDataPoints).length > 0) {
          const { data: curLead } = await supabase
            .from("crm_leads")
            .select("custom_variables")
            .eq("id", leadId)
            .single();
          const existingVars = curLead?.custom_variables || {};
          leadUpdates.custom_variables = { ...existingVars, ...extractedDataPoints };
        }

        // If lead_score or priority indicator was provided
        if (extractedDataPoints.lead_score) {
          const scoreNum = Number(extractedDataPoints.lead_score);
          if (!isNaN(scoreNum) && scoreNum >= 75) {
            leadUpdates.priority = "urgent";
          } else if (!isNaN(scoreNum) && scoreNum >= 50) {
            leadUpdates.priority = "high";
          }
        }

        await supabase
          .from("crm_leads")
          .update(leadUpdates)
          .eq("id", leadId);

        // 13. Create concise activity note in crm_notes
        const callTimeStr = new Date().toLocaleString("en-US", {
          timeZone: "Asia/Kolkata",
          dateStyle: "medium",
          timeStyle: "short",
        });
        const durationText = durationSecs > 0 
          ? `${Math.floor(durationSecs / 60)}m ${durationSecs % 60}s` 
          : `${durationSecs}s`;
        const outcomeText = summaryTitle || (status === "done" ? "Completed" : status.toUpperCase());

        const noteContent = `📞 AI Voice Call ${status === "failed" ? "failed" : "completed"} at ${callTimeStr} (Duration: ${durationText}). Outcome: ${outcomeText}`;

        await supabase.from("crm_notes").insert({
          lead_id: leadId,
          author_name: data.agent_name || "ElevenLabs AI Agent",
          content: noteContent.trim(),
        });
      }

      // 14. Trigger Follow-up Agent Webhook ONCE in background so ElevenLabs gets 200 OK immediately (<500ms) without retrying!
      if (leadId || toNumber) {
        const dispatchTask = fetch(`${supabaseUrl}/functions/v1/automation-api`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${supabaseServiceKey}`,
          },
          body: JSON.stringify({
            action: "trigger_followup_webhook",
            lead_id: leadId || undefined,
            phone_number: toNumber || undefined,
            call_log_id: callLogId || undefined,
            trigger_condition: "after_call_finished",
            call_status: status,
            call_summary: summary,
            call_duration: durationSecs,
          }),
        }).catch((fwErr) => {
          console.error("Failed to trigger Follow-up Agent Webhook after call:", fwErr);
        });

        if (typeof (globalThis as any).EdgeRuntime !== "undefined" && typeof (globalThis as any).EdgeRuntime.waitUntil === "function") {
          (globalThis as any).EdgeRuntime.waitUntil(dispatchTask);
        } else {
          await dispatchTask;
        }
      }

      return new Response(
        JSON.stringify({ 
          success: true, 
          conversation_id: conversationId,
          call_log_id: callLogId,
          status: status,
          recording_url: recordingUrl,
          extracted_data_points: extractedDataPoints,
          followup_webhook_dispatched: true,
        }), 
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Internal error";
      console.error("Error processing ElevenLabs webhook:", err);
      return new Response(JSON.stringify({ error: errorMessage }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  return new Response("Method Not Allowed", { status: 405 });
});
