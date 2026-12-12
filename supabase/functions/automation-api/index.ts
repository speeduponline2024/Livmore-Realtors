import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatchRequirementAlerts, extractRequirementFields, shortenCallAgenda } from "./requirement-alerts.ts";
import { normalizeTeamPhone, sendTeamWhatsAppText, teamWhatsAppRecipients } from "./team-whatsapp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key, x-phone-number, x-mobile-number, x-phone, x-action, x-stage-slug, x-stage-id, x-lead-id, phone-number, mobile-number, *",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const reqUrl = new URL(req.url);
  const queryAction = reqUrl.searchParams.get("action");

  // Stream Audio Recording (Publicly streamable for valid conversation_id)
  if (queryAction === "get_call_audio" || req.headers.get("x-action") === "get_call_audio") {
    const conversationId = reqUrl.searchParams.get("conversation_id");
    if (!conversationId) {
      return new Response(JSON.stringify({ error: "Missing conversation_id query parameter" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: elSettings } = await supabase
      .from("elevenlabs_settings")
      .select("api_key")
      .limit(1)
      .maybeSingle();

    if (!elSettings?.api_key) {
      return new Response(JSON.stringify({ error: "ElevenLabs API key not configured" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const audioRes = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversations/${conversationId}/audio`,
      {
        headers: {
          "xi-api-key": elSettings.api_key,
          "Accept": "audio/mpeg",
        },
      }
    );

    if (!audioRes.ok) {
      return new Response(JSON.stringify({ error: "Call recording not found or still processing" }), {
        status: audioRes.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(audioRes.body, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  // Helper: Robust Datetime Parser with Asia/Kolkata (IST, UTC+05:30) default timezone
  function parseDateToIso(val: unknown, defaultTzOffset = "+05:30"): string | null {
    if (val === null || val === undefined) return null;

    // 1. Numeric timestamp (seconds or milliseconds)
    if (typeof val === "number" || (/^\d{10,13}$/).test(String(val).trim())) {
      const num = Number(val);
      const ms = num < 10000000000 ? num * 1000 : num;
      const d = new Date(ms);
      return !isNaN(d.getTime()) ? d.toISOString() : null;
    }

    const str = String(val).trim();
    if (!str) return null;

    // 2. If string already has explicit timezone (Z, +05:30, -04:00, etc.)
    const hasTimezone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(str);
    if (hasTimezone) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) return d.toISOString();
    }

    // 3. String without timezone: e.g. "2026-09-20 13:15:00" or "2026-09-20T13:15:00"
    let normalized = str.replace(/\s+/, "T");

    // If "yyyy-MM-ddTHH:mm" without seconds, add ":00"
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) {
      normalized += ":00";
    }

    // Match ISO datetime without timezone and append default Indian Standard Time (+05:30)
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(normalized)) {
      const withOffset = normalized + defaultTzOffset;
      const dWithOffset = new Date(withOffset);
      if (!isNaN(dWithOffset.getTime())) {
        return dWithOffset.toISOString();
      }
    }

    // Fallback standard parsing
    const fallback = new Date(str);
    return !isNaN(fallback.getTime()) ? fallback.toISOString() : null;
  }

  // Brochure PDF Constants (Configurable via env var or dynamically rooted at active Supabase storage)
  const BROCHURE_PDF_URL = Deno.env.get("BROCHURE_PDF_URL") || `${supabaseUrl}/storage/v1/object/public/media/1790396645645_Sales_Presentation_-_Arcadia.pdf`;
  const BROCHURE_FILENAME = Deno.env.get("BROCHURE_FILENAME") || "Sales_Presentation_-_Arcadia.pdf";
  const BROCHURE_CAPTION = Deno.env.get("BROCHURE_CAPTION") || "Sales Presentation - Arcadia";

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

  // Helper: Test whether a name is generic/placeholder rather than an actual human name
  function isGenericLeadName(name?: string | null): boolean {
    if (!name) return true;
    const s = name.trim().toLowerCase();
    return (
      s.startsWith("lead ") ||
      s.startsWith("lead -") ||
      s.startsWith("lead-") ||
      s.startsWith("whatsapp user") ||
      s === "customer" ||
      s === "user" ||
      s === "unknown" ||
      /^\+?\d{7,15}$/.test(s.replace(/[\s-]/g, ""))
    );
  }

  // Helper: Sanitize, validate, and split multiple concatenated phone numbers from instant forms or CSV imports
  function parseAndSanitizePhoneNumber(rawInput: unknown): {
    primaryPhone: string;
    secondaryPhone: string | null;
    allPhones: string[];
  } {
    if (!rawInput) return { primaryPhone: "", secondaryPhone: null, allPhones: [] };

    const str = String(rawInput).trim();

    // 1. Check if separated by common delimiters: /, comma, &, or, and, semicolon, pipe, newline
    const parts = str.split(/[/,;&|\n]|\s+or\s+|\s+and\s+/i)
      .map(p => p.trim())
      .filter(Boolean);

    const candidatePhones: string[] = [];

    for (const part of parts) {
      const digitsOnly = part.replace(/\D/g, "");
      if (digitsOnly.length >= 10) {
        candidatePhones.push(digitsOnly);
      }
    }

    // 2. If only 1 part was found, but it has >= 20 digits, it might be 2 phone numbers fused together
    if (candidatePhones.length <= 1) {
      const singleDigits = str.replace(/\D/g, "");
      // Case 2a: 24 digits (e.g. 91xxxxxxxxxx91xxxxxxxxxx)
      if (singleDigits.length === 24 && singleDigits.startsWith("91")) {
        candidatePhones.length = 0;
        candidatePhones.push(singleDigits.slice(0, 12), singleDigits.slice(12));
      }
      // Case 2b: 22 digits (91xxxxxxxxxxxxxxxxxxxx or xxxxxxxxxx91xxxxxxxxxx)
      else if (singleDigits.length === 22) {
        if (singleDigits.startsWith("91")) {
          candidatePhones.length = 0;
          candidatePhones.push(singleDigits.slice(0, 12), singleDigits.slice(12));
        } else if (singleDigits.slice(10, 12) === "91") {
          candidatePhones.length = 0;
          candidatePhones.push(singleDigits.slice(0, 10), singleDigits.slice(10));
        }
      }
      // Case 2c: 20 digits (xxxxxxxxxxxxxxxxxxxx: two 10-digit Indian numbers)
      else if (singleDigits.length === 20) {
        candidatePhones.length = 0;
        candidatePhones.push(singleDigits.slice(0, 10), singleDigits.slice(10));
      } else if (singleDigits.length >= 10 && candidatePhones.length === 0) {
        candidatePhones.push(singleDigits);
      }
    }

    // 3. Format candidates to standard Indian / E.164 (10-digit Indian numbers prefixed with 91)
    const formatted = candidatePhones.map(digits => {
      if (digits.length === 10 && /^[6-9]/.test(digits)) {
        return "91" + digits;
      }
      if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) {
        return "91" + digits.slice(1);
      }
      if (digits.length === 12 && digits.startsWith("91")) {
        return digits;
      }
      return digits;
    });

    const primaryPhone = formatted[0] || str.replace(/\D/g, "");
    const secondaryPhone = formatted.length > 1 ? formatted[1] : null;

    return {
      primaryPhone,
      secondaryPhone,
      allPhones: formatted,
    };
  }

  // Helper: Extract full_name, first_name, and last_name from payload or contact
  function extractLeadName(body: any, contact?: any): {
    fullName: string | null;
    firstName: string;
    lastName: string;
  } {
    const candidates = [
      body?.full_name,
      body?.name,
      body?.lead_name,
      body?.fullName,
      body?.leadName,
      body?.["Full Name"],
      body?.["full_name"],
      body?.["Name"],
      body?.["Customer Name"],
      body?.["customer_name"],
      body?.variables?.full_name,
      body?.variables?.["Full Name"],
      body?.variables?.name,
      body?.variables?.["Name"],
      body?.variables?.lead_name,
      body?.variables?.["Customer Name"],
      body?.variables?.customer_name,
      body?.custom_variables?.full_name,
      body?.custom_variables?.["Full Name"],
      body?.custom_variables?.name,
      body?.custom_variables?.lead_name,
    ];

    let rawName: string | null = null;
    for (const c of candidates) {
      if (typeof c === "string" && c.trim() && !isGenericLeadName(c)) {
        rawName = c.trim();
        break;
      }
    }

    const candFirst =
      body?.first_name ||
      body?.["First Name"] ||
      body?.firstName ||
      body?.firstname ||
      body?.variables?.first_name ||
      body?.variables?.["First Name"] ||
      body?.variables?.firstName ||
      body?.variables?.firstname ||
      body?.custom_variables?.first_name ||
      body?.custom_variables?.["First Name"] ||
      body?.custom_variables?.firstName ||
      body?.custom_variables?.firstname;

    const candLast =
      body?.last_name ||
      body?.["Last Name"] ||
      body?.lastName ||
      body?.lastname ||
      body?.variables?.last_name ||
      body?.variables?.["Last Name"] ||
      body?.variables?.lastName ||
      body?.variables?.lastname ||
      body?.custom_variables?.last_name ||
      body?.custom_variables?.["Last Name"] ||
      body?.custom_variables?.lastName ||
      body?.custom_variables?.lastname;

    if (!rawName && (candFirst || candLast)) {
      const combined = [candFirst, candLast].filter(Boolean).map(s => String(s).trim()).join(" ");
      if (combined && !isGenericLeadName(combined)) {
        rawName = combined;
      }
    }

    if (!rawName && contact?.name && !isGenericLeadName(contact.name)) {
      rawName = contact.name.trim();
    }

    if (!rawName) {
      return {
        fullName: null,
        firstName: "Customer",
        lastName: "",
      };
    }

    const parts = rawName.split(/\s+/).filter(Boolean);
    const firstName = candFirst ? String(candFirst).trim() : (parts[0] || rawName);
    const lastName = candLast ? String(candLast).trim() : (parts.length > 1 ? parts.slice(1).join(" ") : "");

    return {
      fullName: rawName,
      firstName,
      lastName,
    };
  }

  // Helper: Fuzzy case-insensitive and delimiter-insensitive key matcher for variables
  function findVariableValue(lookupKey: string, ...sources: (Record<string, unknown> | null | undefined)[]): string | null {
    if (!lookupKey) return null;
    const cleanKey = lookupKey.trim().toLowerCase().replace(/[\s_-]+/g, "");

    for (const src of sources) {
      if (!src || typeof src !== "object") continue;

      // 1. Direct exact match
      if (src[lookupKey] !== undefined && src[lookupKey] !== null) {
        const val = String(src[lookupKey]).trim();
        if (val) return val;
      }

      // 2. Fuzzy normalized match across keys
      for (const [k, v] of Object.entries(src)) {
        if (v === undefined || v === null) continue;
        const normK = k.trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (normK === cleanKey) {
          const val = String(v).trim();
          if (val) return val;
        }
      }
    }

    return null;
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

  // Pre-approved templates known to have zero body variables
  const ZERO_VARIABLE_TEMPLATES = new Set(["welcome_final_u", "welcome_new_2"]);

  // Built-in approved template body fallbacks for instant offline/cold-cache rendering
  const BUILTIN_TEMPLATE_BODIES: Record<string, string> = {
    welcome_new: "Hello {{1}}\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project.\n\nLooking forward to connecting with you!",
    welcome_new_2: "Hello\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project. May I know your good name?\n\nLooking forward to connecting with you!",
    welcome_final_u: "Hello\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project.\n\nLooking forward to connecting with you!",
    township_3d_walkthrough: "Hi {{1}} Ji,\nI wanted to share something that brochures and photos simply can't capture.\nThis is a 3D walkthrough of Krisala × Hiranandani Township — it'll give you a real sense of the open spaces, the community design, and how everyday life would feel inside the township.\nTake a minute to watch it, preferably with your family. 😊\nMost buyers tell me this is the moment they thought — \"I need to see this in person.\"\nWhenever you feel ready, I'd be happy to arrange a visit.",
    township_3d_walkthrough_2nd: "Hi {{1}} Ji,\nI wanted to share something that brochures and photos simply can't capture.\nThis is a 3D walkthrough of Krisala × Hiranandani Township — it'll give you a real sense of the open spaces, the community design, and how everyday life would feel inside the township.\nTake a minute to watch it, preferably with your family. 😊\nMost buyers tell me this is the moment they thought — \"I need to see this in person.\"\nWhenever you feel ready, I'd be happy to arrange a visit.",
    missed_call_followup2: "Hi {{1}},\nWe reached out today regarding your enquiry for Krisala × Hiranandani Township — and I completely understand that schedules don't always align.\nYour enquiry is still with us, and your preferred requirements haven't changed on our end.\nWhenever you have a free 10 minutes even in the evening , simply let us know and our Senior Property Consultant will call you at that exact time.\nNo follow-up pressure. Just a conversation when you're ready. 😊",
    call_booking_confirmation2: "Hello {{1}} 👋\nThank you for sharing your requirements with me today.\nI've made a note of everything. Our Senior Property Consultant will personally connect with you at your preferred time to discuss the most suitable options based on your requirements.\n\n📞 Scheduled Call: {{2}}\nIf the timing changes, simply reply here and we'll adjust.\nWe look forward to speaking with you!\n\nWarm regards,\nSantosh S.",
    site_visit_confirmation2: "Hello {{1}} 👋\nYour site visit to Krisala × Hiranandani Township, North Hinjewadi has been confirmed!\n\n📅 Date: {{2}}\n⏰ Time: {{3}}\n📍 Location: Krisala × Hiranandani Township, Hinjewadi Phase 3, Pune\n\nOur Senior Property Consultant will be there to welcome you and give you a comprehensive tour of the 105-acre masterplan, actual sample flats, and upcoming amenities.\n\nSee you soon!",
    soft_site_visit_invite2: "Hi {{1}} Ji,\nChoosing a home is a big family decision, and no brochure or call can replace the feeling of actually walking the township.\nI'd love to invite you and your family for an exclusive preview visit to Krisala × Hiranandani Township in North Hinjewadi.\nWe can arrange a private tour of the 105-acre masterplan, sample units, and landscaped zones whenever it suits your schedule.\nWould this weekend or a weekday work better for you?",
    township_lifestyle_story2: "Hello {{1}} Ji,\nBeyond square footage and floor plans, what truly defines Krisala × Hiranandani Township is the lifestyle it creates.\nWith 32+ lifestyle amenities, acres of dedicated green zones, international school within the campus, and seamless connectivity to Hinjewadi IT parks — it's designed so you spend less time commuting and more time living.\nTake a moment to explore the township experience.",
    payment_plan_overview: "Hello {{1}} Ji,\nHere is the payment plan overview for Krisala × Hiranandani Township:\nFlexible builder subvention schemes and special festive payment milestones are currently available for {{2}} configurations.\nAll major banks (SBI, HDFC, ICICI, Axis) have approved project loans with simplified processing.\nWould you like me to share a customized cost sheet tailored to your preferred unit?",
    nri_welcome_process: "Hello {{1}} Ji,\nThank you for your interest in Krisala × Hiranandani Township.\nSince you're currently based overseas, I want to make sure you have complete clarity on the buying process for NRI buyers:\n✅ RERA registered — fully transparent & legally protected\n✅ All major banks approved for NRI home loans\n✅ NRO/NRE account payments accepted\n✅ Power of Attorney can be arranged if needed\n✅ End-to-end documentation support provided\n✅ FEMA compliance fully handled\nWould you like to schedule a call at a time that's convenient for your timezone?",
    busy_buyer_respect_time: "Hi {{1}} Ji,\nI know your schedule must be extremely busy, so I'll keep this brief.\nWe had noted your interest in Krisala × Hiranandani Township, North Hinjewadi.\nWhenever you find 5 minutes to spare, feel free to drop a reply or let us know a preferred time to connect. No pressure at all.",
    zoyaa_density_privacy: "Hello {{1}} Ji,\nDiscover ultra-exclusive low-density living at Krisala × Hiranandani Township.\nThoughtfully designed layouts ensuring maximum privacy, panoramic forest views, and premium architectural finishes.\nLet me know if you would like unit floor plans and detailed pricing sent across."
  };

  // Helper: Cache for Meta template body texts
  const templateBodyCache: Record<string, string> = {};

  // Helper: Determine expected body variable count for a Meta template
  async function getTemplateExpectedVarCount(
    wabaId: string | null | undefined,
    accessToken: string | null | undefined,
    templateName: string,
    explicitHint?: number | null
  ): Promise<number | null> {
    if (explicitHint !== undefined && explicitHint !== null && !isNaN(explicitHint)) {
      return explicitHint;
    }
    if (!templateName) return null;
    const lower = templateName.toLowerCase().trim();
    if (ZERO_VARIABLE_TEMPLATES.has(lower)) {
      return 0;
    }

    let templateBody: string | null = templateBodyCache[templateName] || BUILTIN_TEMPLATE_BODIES[lower] || BUILTIN_TEMPLATE_BODIES[templateName] || null;

    if (!templateBody && wabaId && accessToken) {
      try {
        const url = `https://graph.facebook.com/v21.0/${wabaId}/message_templates?name=${encodeURIComponent(templateName)}`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (res.ok) {
          const data = await res.json();
          const tpl = data.data?.[0];
          const bodyComp = tpl?.components?.find((c: any) => c.type === "BODY");
          if (bodyComp?.text !== undefined) {
            templateBody = bodyComp.text;
            templateBodyCache[templateName] = bodyComp.text;
          }
        }
      } catch (e) {
        console.error(`[getTemplateExpectedVarCount] Error fetching template body for ${templateName}:`, e);
      }
    }

    if (templateBody !== null && templateBody !== undefined) {
      const matches = templateBody.match(/\{\{(\d+)\}\}/g) || [];
      const uniqueIndices = new Set(matches.map((m: string) => m.replace(/\D/g, "")));
      return uniqueIndices.size;
    }

    return null;
  }

  // Helper: Fetch and resolve full template body with variable substitutions
  async function resolveTemplateFullText(
    wabaId: string | null | undefined,
    accessToken: string | null | undefined,
    templateName: string,
    variables: Record<string, unknown> | Array<unknown> | null | undefined,
    fallbackText?: string
  ): Promise<string> {
    if (!templateName) return fallbackText || "";
    const lower = templateName.toLowerCase().trim();
    let templateBody: string | null = templateBodyCache[templateName] || BUILTIN_TEMPLATE_BODIES[lower] || BUILTIN_TEMPLATE_BODIES[templateName] || null;

    if (!templateBody && wabaId && accessToken) {
      try {
        const url = `https://graph.facebook.com/v21.0/${wabaId}/message_templates?name=${encodeURIComponent(templateName)}`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (res.ok) {
          const data = await res.json();
          const tpl = data.data?.[0];
          const bodyComp = tpl?.components?.find((c: any) => c.type === "BODY");
          if (bodyComp?.text) {
            templateBody = bodyComp.text;
            templateBodyCache[templateName] = bodyComp.text;
          }
        }
      } catch (e) {
        console.error(`[resolveTemplateFullText] Error fetching template body for ${templateName}:`, e);
      }
    }

    if (!templateBody) {
      return fallbackText || `[Template: ${templateName}]`;
    }

    let rendered = templateBody;
    if (Array.isArray(variables)) {
      variables.forEach((val, idx) => {
        const placeholder = new RegExp(`\\{\\{${idx + 1}\\}\\}`, "g");
        rendered = rendered.replace(placeholder, String(val ?? ""));
      });
    } else if (typeof variables === "object" && variables !== null) {
      Object.keys(variables).forEach((k) => {
        const placeholder = new RegExp(`\\{\\{${k}\\}\\}`, "g");
        rendered = rendered.replace(placeholder, String((variables as Record<string, unknown>)[k] ?? ""));
      });
    }

    // Clean up any remaining unpopulated {{n}} placeholders
    rendered = rendered.replace(/\{\{\d+\}\}/g, "").trim();
    return rendered || fallbackText || `[Template: ${templateName}]`;
  }

  // Helper: Append outbound message or template to n8n_chat_histories in LangChain format
  async function appendToN8nChatHistory(
    supabaseClient: any,
    phoneNumber: string,
    content: string
  ): Promise<void> {
    try {
      const cleanSessionId = String(phoneNumber || "").replace(/\D/g, "");
      if (!cleanSessionId || !content || !content.trim()) return;

      const trimmedContent = content.trim();

      // Check recent entries to prevent double-inserting if n8n or another worker already logged it
      const { data: recent } = await supabaseClient
        .from("n8n_chat_histories")
        .select("id, message")
        .eq("session_id", cleanSessionId)
        .order("id", { ascending: false })
        .limit(3);

      const isDuplicate = recent?.some((r: any) => {
        const msgContent = r?.message?.content;
        return typeof msgContent === "string" && msgContent.trim() === trimmedContent;
      });

      if (isDuplicate) {
        console.log(`[appendToN8nChatHistory] Message already exists in n8n_chat_histories for ${cleanSessionId}. Skipping.`);
        return;
      }

      const payload = {
        type: "ai",
        content: trimmedContent,
        tool_calls: [],
        additional_kwargs: {},
        response_metadata: {},
        invalid_tool_calls: [],
      };

      const { error } = await supabaseClient
        .from("n8n_chat_histories")
        .insert({
          session_id: cleanSessionId,
          message: payload,
        });

      if (error) {
        console.error(`[appendToN8nChatHistory] Error inserting for ${cleanSessionId}:`, error);
      } else {
        console.log(`[appendToN8nChatHistory] Synced AI message to n8n_chat_histories for ${cleanSessionId}`);
      }
    } catch (err) {
      console.error("[appendToN8nChatHistory] Exception:", err);
    }
  }

  // Helper: Dispatch Arcadia Brochure PDF document via Meta WhatsApp Cloud API
  async function sendBrochurePdfToLead(
    supabaseClient: any,
    targetPhone: string,
    leadId?: string | null,
    contactId?: string | null,
    leadName?: string | null
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanPhone = String(targetPhone).replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 10) {
      console.warn(`[sendBrochurePdfToLead] Invalid phone: ${targetPhone}`);
      return { success: false, error: "Invalid phone number" };
    }

    // Fetch Meta credentials
    const { data: metaSettings } = await supabaseClient
      .from("meta_settings")
      .select("phone_number_id, access_token")
      .limit(1)
      .maybeSingle();

    const phoneNumberId = metaSettings?.phone_number_id || Deno.env.get("META_PHONE_NUMBER_ID");
    const accessToken = metaSettings?.access_token || Deno.env.get("META_ACCESS_TOKEN");

    if (!phoneNumberId || !accessToken) {
      console.warn("[sendBrochurePdfToLead] Meta WhatsApp credentials not configured");
      return { success: false, error: "Meta WhatsApp credentials not configured in meta_settings" };
    }

    const now = new Date().toISOString();
    let resolvedContactId = contactId;
    if (!resolvedContactId) {
      const last10 = cleanPhone.slice(-10);
      let { data: existingContact } = await supabaseClient
        .from("contacts")
        .select("id")
        .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
        .maybeSingle();

      if (!existingContact) {
        const { data: createdContact } = await supabaseClient
          .from("contacts")
          .insert({
            phone_number: cleanPhone,
            name: leadName || `Lead ${cleanPhone}`,
            last_message_at: now,
          })
          .select("id")
          .single();
        existingContact = createdContact;
      }
      resolvedContactId = existingContact?.id;
    }

    let convId: string | null = null;
    if (resolvedContactId) {
      const { data: existingConv } = await supabaseClient
        .from("conversations")
        .select("id")
        .eq("contact_id", resolvedContactId)
        .maybeSingle();

      if (existingConv) {
        convId = existingConv.id;
      } else {
        const { data: newConv } = await supabaseClient
          .from("conversations")
          .insert({
            contact_id: resolvedContactId,
            last_message_text: `📎 ${BROCHURE_FILENAME}`,
            last_message_at: now,
            status: "open",
          })
          .select("id")
          .single();
        convId = newConv?.id || null;
      }
    }

    const metaPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanPhone,
      type: "document",
      document: {
        link: BROCHURE_PDF_URL,
        caption: BROCHURE_CAPTION,
        filename: BROCHURE_FILENAME,
      },
    };

    console.log(`[sendBrochurePdfToLead] Dispatching Arcadia brochure PDF to ${cleanPhone}...`);

    try {
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(metaPayload),
      });

      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        const errObj = metaData?.error;
        let fullErrMsg = errObj?.message || "Meta API Error";
        if (errObj?.error_data?.details) fullErrMsg = `${fullErrMsg}: ${errObj.error_data.details}`;
        if (errObj?.code) fullErrMsg = `[Meta Error ${errObj.code}] ${fullErrMsg}`;

        console.error(`[sendBrochurePdfToLead] Failed sending brochure to ${cleanPhone}:`, fullErrMsg);

        if (convId && resolvedContactId) {
          await supabaseClient.from("messages").insert({
            conversation_id: convId,
            contact_id: resolvedContactId,
            direction: "outbound",
            sender_type: "agent",
            message_type: "document",
            body: `📎 ${BROCHURE_FILENAME}`,
            media_url: BROCHURE_PDF_URL,
            media_type: "application/pdf",
            status: "failed",
            error_message: fullErrMsg,
            raw_payload: metaData || null,
          });

          await supabaseClient
            .from("conversations")
            .update({
              last_message_text: `⚠️ [Delivery Failed] 📎 ${BROCHURE_FILENAME}`,
              last_message_at: now,
            })
            .eq("id", convId);
        }

        if (leadId) {
          await supabaseClient.from("crm_notes").insert({
            lead_id: leadId,
            author_name: "Brochure Automation",
            content: `⚠️ Failed to send Arcadia Sales Presentation PDF to ${cleanPhone}: ${fullErrMsg}`,
          });
        }

        return { success: false, error: fullErrMsg };
      }

      const wamid = metaData.messages?.[0]?.id;
      console.log(`[sendBrochurePdfToLead] Successfully delivered brochure PDF to ${cleanPhone} (wamid: ${wamid})`);

      if (convId && resolvedContactId) {
        await supabaseClient.from("messages").insert({
          conversation_id: convId,
          contact_id: resolvedContactId,
          meta_message_id: wamid,
          direction: "outbound",
          sender_type: "agent",
          message_type: "document",
          body: `📎 ${BROCHURE_FILENAME}`,
          media_url: BROCHURE_PDF_URL,
          media_type: "application/pdf",
          status: "sent",
          error_message: null,
        });

        await supabaseClient
          .from("conversations")
          .update({
            last_message_text: `📎 ${BROCHURE_FILENAME}`,
            last_message_at: now,
          })
          .eq("id", convId);

        // Sync brochure dispatch to n8n_chat_histories
        await appendToN8nChatHistory(
          supabaseClient,
          cleanPhone,
          `📎 ${BROCHURE_FILENAME}`
        );
      }

      if (leadId) {
        await supabaseClient.from("crm_notes").insert({
          lead_id: leadId,
          author_name: "Brochure Automation",
          content: `📄 Sent Arcadia Sales Presentation PDF (${BROCHURE_FILENAME}) to ${cleanPhone} via WhatsApp.`,
        });
      }

      return { success: true, messageId: wamid };
    } catch (netErr: any) {
      console.error(`[sendBrochurePdfToLead] Network error sending brochure:`, netErr);
      return { success: false, error: netErr?.message || "Network exception sending brochure" };
    }
  }

  // Helper: Retrieve all call logs and generate consolidated multi-call summary
  async function handleGetCallHistory(rawPhone: string | null | undefined) {
    if (!rawPhone) {
      return new Response(JSON.stringify({ 
        error: "Missing phone or phone_number parameter. Please pass ?phone=... in the URL query." 
      }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cleanPhone = String(rawPhone).replace(/\D/g, "");
    const last10 = cleanPhone.slice(-10);

    // 1. Check for contact and lead matching this number
    let contactId: string | null = null;
    let leadId: string | null = null;

    if (cleanPhone) {
      const { data: contact } = await supabase
        .from("contacts")
        .select("id")
        .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
        .maybeSingle();

      if (contact) {
        contactId = contact.id;
        const { data: lead } = await supabase
          .from("crm_leads")
          .select("id")
          .eq("contact_id", contact.id)
          .maybeSingle();
        leadId = lead?.id || null;
      }
    }

    // 2. Fetch all call logs for this lead or phone number, ordered chronologically
    let query = supabase
      .from("call_logs")
      .select("id, to_number, status, duration_seconds, transcript, summary, recording_url, created_at, call_started_at, elevenlabs_conversation_id")
      .order("created_at", { ascending: true });

    if (contactId && leadId) {
      query = query.or(`to_number.eq.${cleanPhone},to_number.ilike.%${last10}%,contact_id.eq.${contactId},lead_id.eq.${leadId}`);
    } else if (contactId) {
      query = query.or(`to_number.eq.${cleanPhone},to_number.ilike.%${last10}%,contact_id.eq.${contactId}`);
    } else {
      query = query.or(`to_number.eq.${cleanPhone},to_number.ilike.%${last10}%`);
    }

    const { data: calls, error: callsError } = await query;

    if (callsError) {
      console.error("Error fetching call logs:", callsError);
      return new Response(JSON.stringify({ 
        error: "Failed to fetch call history", 
        details: callsError.message 
      }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!calls || calls.length === 0) {
      const noCallsMsg = "No calls have happened yet";
      return new Response(JSON.stringify({
        success: true,
        phone_number: cleanPhone,
        total_calls: 0,
        call_history_summary: noCallsMsg,
        call_summary: noCallsMsg,
        call_history: noCallsMsg,
        calls: [],
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Format calls into structured list and consolidated string
    const formattedCalls = calls.map((c: any, index: number) => {
      const callNum = index + 1;
      const dateStr = c.call_started_at || c.created_at;
      let formattedDate = dateStr;
      try {
        formattedDate = new Date(dateStr).toLocaleString("en-US", {
          timeZone: "Asia/Kolkata",
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        });
      } catch {
        // fallback
      }

      const status = c.status || "unknown";
      const duration = c.duration_seconds != null ? `${c.duration_seconds}s` : "0s";

      let summaryText = c.summary?.trim();
      if (!summaryText && Array.isArray(c.transcript) && c.transcript.length > 0) {
        summaryText = c.transcript
          .map((t: any) => `${t.role === 'agent' ? 'AI' : 'Lead'}: ${t.message}`)
          .slice(0, 4)
          .join(" | ");
      }
      if (!summaryText) {
        summaryText = status === "completed" ? "Call completed with no summary available." : `Call ended with status: ${status}.`;
      }

      return {
        call_number: callNum,
        id: c.id,
        date_time: dateStr,
        formatted_date: formattedDate,
        status,
        duration_seconds: c.duration_seconds || 0,
        summary: summaryText,
        recording_url: c.recording_url || (c.elevenlabs_conversation_id ? `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${c.elevenlabs_conversation_id}` : null),
      };
    });

    const consolidatedSummary = formattedCalls.map((c: any) => 
      `Call ${c.call_number} (${c.formatted_date}):\nStatus: ${c.status} | Duration: ${c.duration_seconds}s\nSummary: ${c.summary}`
    ).join("\n\n");

    return new Response(JSON.stringify({
      success: true,
      phone_number: cleanPhone,
      total_calls: formattedCalls.length,
      call_history_summary: consolidatedSummary,
      call_summary: consolidatedSummary,
      call_history: consolidatedSummary,
      calls: formattedCalls,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Helper to resolve lead stage by slug, name, normalized alphanumeric match, or auto-create if valid new stage
  async function resolveStage(stageInput: string): Promise<{ id: string; name: string; slug: string } | null> {
    if (!stageInput || typeof stageInput !== "string") return null;
    const clean = stageInput.trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();
    if (["null", "undefined", "n/a", "none", "nil", "-", "false", "true", "unknown"].includes(lower)) {
      return null;
    }

    const slugified = lower.replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
    const normAlpha = lower.replace(/[^a-z0-9]/g, "");

    const { data: allStages } = await supabase
      .from("crm_stages")
      .select("id, slug, name, position")
      .order("position", { ascending: true });

    const stageList = allStages || [];

    // Canonical alias normalization for standard Real Estate pipeline stages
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
      "consultation-call-scheduled": "call_scheduled",
      "call-completed": "call_completed",
      "call_completed": "call_completed",
      "call-done": "call_completed",
      "call_done": "call_completed",
      "visit-scheduled": "visit_scheduled",
      "visit_scheduled": "visit_scheduled",
      "site-visit-scheduled": "visit_scheduled",
      "site_visit_scheduled": "visit_scheduled",
      "site-visit-booked": "visit_scheduled",
      "visit-completed": "visit_completed",
      "visit_completed": "visit_completed",
      "site-visit-completed": "visit_completed",
      "site_visit_completed": "visit_completed",
      "site-visit-done": "visit_completed",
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
      "closed-lost": "lost",
      "closed_lost": "lost",
    };

    const canonicalSlug = stageAliasMap[slugified] || stageAliasMap[clean.toLowerCase().replace(/\s+/g, "-")] || stageAliasMap[normAlpha];

    // 0. Canonical alias match against database slug or name
    if (canonicalSlug) {
      const aliasMatch = stageList.find(
        (s: any) =>
          s.slug?.toLowerCase() === canonicalSlug ||
          s.slug?.toLowerCase().replace(/[\s_-]+/g, "") === canonicalSlug.replace(/[\s_-]+/g, "")
      );
      if (aliasMatch) return aliasMatch;
    }

    // 1. Exact slug match
    let matched = stageList.find((s: any) => s.slug?.toLowerCase() === slugified || s.slug?.toLowerCase().replace(/_/g, "-") === slugified);
    if (matched) return matched;

    // 2. Exact name match (case-insensitive)
    matched = stageList.find((s: any) => s.name?.toLowerCase() === lower);
    if (matched) return matched;

    // 3. Normalized alphanumeric match (ignores spaces, hyphens, underscores, punctuation)
    matched = stageList.find((s: any) => s.name?.toLowerCase().replace(/[^a-z0-9]/g, "") === normAlpha);
    if (matched) return matched;

    // 4. Substring / contains match
    if (normAlpha.length >= 4) {
      matched = stageList.find((s: any) => {
        const sNameNorm = (s.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const sSlugNorm = (s.slug || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        return (
          (sNameNorm && (sNameNorm.includes(normAlpha) || normAlpha.includes(sNameNorm))) ||
          (sSlugNorm && (sSlugNorm.includes(normAlpha) || normAlpha.includes(sSlugNorm)))
        );
      });
      if (matched) return matched;
    }

    // 5. If stageInput is a valid human-readable stage name not yet in crm_stages, auto-create it so pipeline never drops a stage update
    if (clean.length >= 2 && clean.length <= 60 && slugified.length >= 2) {
      const palette = [
        "#3b82f6", "#06b6d4", "#8b5cf6", "#eab308", "#14b8a6",
        "#f97316", "#ec4899", "#6366f1", "#10b981", "#f59e0b",
        "#0ea5e9", "#a855f7", "#22c55e", "#ef4444"
      ];
      const nextPos = stageList.length > 0 ? Math.max(...stageList.map((s: any) => Number(s.position) || 0)) + 1 : 0;
      const color = palette[nextPos % palette.length];
      // Format nice display title if input was snake_case or kebab-case
      const displayTitle = clean.includes("_") || clean === clean.toLowerCase()
        ? clean.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
        : clean;

      const { data: createdStage } = await supabase
        .from("crm_stages")
        .insert({
          name: displayTitle,
          slug: slugified,
          position: nextPos,
          color,
        })
        .select("id, slug, name")
        .maybeSingle();

      if (createdStage) return createdStage;
    }

    return null;
  }

  // Helper: Format date/time string into readable Indian Standard Time (IST)
  function formatHumanDateTime(isoOrDateStr: string | null | undefined): string {
    if (!isoOrDateStr) return "Not specified";
    try {
      const d = new Date(isoOrDateStr);
      if (isNaN(d.getTime())) return String(isoOrDateStr);
      const datePart = d.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      });
      const timePart = d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      });
      return `${datePart} at ${timePart} (IST)`;
    } catch {
      return String(isoOrDateStr);
    }
  }

  // Helper: Dispatch WhatsApp alert to ALL active team members when a call or site visit is scheduled/updated
  async function notifyTeamMembersOfAppointment(
    supabaseClient: any,
    metaCreds: any,
    autoCfg: any,
    lead: any,
    contact: any,
    appointmentType: "call" | "site_visit",
    appointmentTime: string,
    extraVars: Record<string, any> = {}
  ) {
    try {
      const isMasterEnabled = autoCfg?.is_team_call_notification_enabled ?? true;
      if (!isMasterEnabled) {
        console.log("[Team Alert] Notification skipped: Team notifications globally disabled.");
        return { skipped: true, reason: "Team notifications globally disabled" };
      }

      const recipients = teamWhatsAppRecipients(autoCfg);

      if (recipients.length === 0) {
        console.log("[Team Alert] Notification skipped: No active team member numbers configured.");
        return { skipped: true, reason: "No active team numbers configured" };
      }

      const phoneNumberId = metaCreds?.phone_number_id;
      const accessToken = metaCreds?.access_token;

      if (!phoneNumberId || !accessToken) {
        console.warn("[Team Alert] Meta WhatsApp credentials missing.");
        return { success: false, error: "Meta WhatsApp credentials not configured" };
      }

      const isSiteVisit = appointmentType === "site_visit";
      const isImmediateCall = !isSiteVisit && Date.parse(appointmentTime) <= Date.now() + 60_000;

      // 1. Generate WhatsApp conversation summary
      const contactId = contact?.id || lead?.contact_id;
      let chatSummary = "No prior WhatsApp conversation history.";

      if (contactId) {
        const { data: messages } = await supabaseClient
          .from("messages")
          .select("body, direction, sender_type, created_at")
          .eq("contact_id", contactId)
          .order("created_at", { ascending: false })
          .limit(40);

        const meaningfulMsgs = (messages || []).filter((m: any) => m.body && String(m.body).trim().length > 0).reverse();
        const inboundMsgs = meaningfulMsgs.filter((m: any) => m.direction === "inbound" || m.sender_type === "contact");

        if (meaningfulMsgs.length === 0) {
          chatSummary = "No prior WhatsApp conversation history.";
        } else if (inboundMsgs.length === 0) {
          const lastMsg = meaningfulMsgs[meaningfulMsgs.length - 1];
          const sentDate = lastMsg.created_at ? new Date(lastMsg.created_at).toLocaleDateString("en-IN") : "recently";
          chatSummary = `Outbound message sent on ${sentDate}. Customer has not replied yet.`;
        } else {
          const customVars = (lead?.custom_variables && typeof lead.custom_variables === "object") ? lead.custom_variables : {};
          if (customVars.chat_summary && String(customVars.chat_summary).trim().length > 10) {
            chatSummary = String(customVars.chat_summary).trim();
          } else if (isImmediateCall) {
            chatSummary = `Latest customer message: "${inboundMsgs[inboundMsgs.length - 1].body.trim().slice(0, 150)}"`;
          } else {
            const { data: elSettings } = await supabaseClient
              .from("elevenlabs_settings")
              .select("openai_api_key")
              .limit(1)
              .maybeSingle();

            const openaiKey = (elSettings?.openai_api_key || Deno.env.get("OPENAI_API_KEY") || "").trim();

            if (openaiKey) {
              try {
                const formattedChat = meaningfulMsgs.slice(-25).map((m: any) => {
                  const isCust = m.direction === "inbound" || m.sender_type === "contact";
                  return `[${isCust ? "CUSTOMER" : "AGENT"}]: ${m.body.trim()}`;
                }).join("\n");

                const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
                  method: "POST",
                  signal: AbortSignal.timeout(2500),
                  headers: {
                    "Authorization": `Bearer ${openaiKey}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    model: "gpt-4o-mini",
                    messages: [
                      {
                        role: "system",
                        content: "You are an expert real estate sales assistant. Provide a concise 2-3 sentence executive summary of this WhatsApp conversation with the customer. Highlight: 1) What property/configuration they want, 2) Key budget/location preferences discussed, and 3) Next step/appointment details. Do not include any voice recordings or audio details."
                      },
                      {
                        role: "user",
                        content: formattedChat
                      }
                    ],
                    temperature: 0.2,
                    max_tokens: 220,
                  }),
                });

                if (aiRes.ok) {
                  const aiJson = await aiRes.json();
                  const gen = aiJson.choices?.[0]?.message?.content?.trim();
                  if (gen) chatSummary = gen;
                }
              } catch (aiErr) {
                console.error("[Team Alert] OpenAI summarization error:", aiErr);
              }
            }

            if (!chatSummary || chatSummary === "No prior WhatsApp conversation history.") {
              const lastCust = inboundMsgs[inboundMsgs.length - 1]?.body?.trim() || "";
              chatSummary = `Customer actively engaged on WhatsApp. Latest message: "${lastCust.substring(0, 150)}"`;
            }
          }
        }
      }

      // 2. Format Lead Details & CRM Variables
      const custName = contact?.name || lead?.title || `Lead ${contact?.phone_number || ""}`;
      const custPhone = contact?.phone_number || "Not provided";
      const formattedApptTime = formatHumanDateTime(appointmentTime);
      const stageName = lead?.stage?.name || lead?.stage_name || lead?.stage_slug || (isSiteVisit ? "Site Visit Scheduled" : "Call Scheduled");

      const mergedCustomVars: Record<string, any> = {
        ...(lead?.custom_variables && typeof lead.custom_variables === "object" ? lead.custom_variables : {}),
        ...extraVars,
      };

      const configVal = lead?.configuration || mergedCustomVars.configuration || mergedCustomVars.bhk || "-";
      const budgetVal = lead?.budget || mergedCustomVars.budget || "-";
      const locationVal = lead?.preferred_location || mergedCustomVars.preferred_location || mergedCustomVars.location || "-";
      const timelineVal = lead?.timeline || mergedCustomVars.timeline || "-";

      const ignoredVarKeys = new Set([
        "preferred_call_time", "call_preferred_time", "preffered_call_time",
        "site_visit_time", "site_visit_datetime", "site_visit_scheduled",
        "chat_summary", "chat_summary_at", "all_conversation", "call_history",
        "meta_message_id", "wamid", "is_collected", "configuration", "budget",
        "preferred_location", "timeline", "location", "bhk"
      ]);
      const agendaKeys = /^(?:(?:call(?:ing)?|callback|sales)[\s_-]+)?agenda$/i;
      const agenda = Object.entries(mergedCustomVars).filter(([key]) => agendaKeys.test(key.trim()))
        .map(([, value]) => shortenCallAgenda(value)).find(Boolean);

      const otherVarLines: string[] = [];
      for (const [k, v] of Object.entries(mergedCustomVars)) {
        if (!ignoredVarKeys.has(k) && !agendaKeys.test(k.trim()) && v !== null && v !== undefined && String(v).trim() !== "") {
          const displayKey = k.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          otherVarLines.push(`• *${displayKey}:* ${String(v).trim()}`);
        }
      }

      // 3. Assemble Clean WhatsApp Message
      const headerTitle = isSiteVisit 
        ? `🏡 *NEW SITE VISIT SCHEDULED - LEAD ALERT*` 
        : isImmediateCall ? `🚨 *CALLBACK REQUESTED NOW - LEAD ALERT*` : `🚨 *NEW CALL SCHEDULED - LEAD ALERT*`;
      const apptLabel = isSiteVisit ? `Scheduled Site Visit Time` : `Scheduled Call Time`;

      let messageText = `${headerTitle}\n\n`;
      messageText += `👤 *Customer Details:*\n`;
      messageText += `• *Name:* ${custName}\n`;
      messageText += `• *Phone:* +${custPhone}\n`;
      messageText += `• *Current Stage:* ${stageName}\n\n`;
      messageText += `📅 *${apptLabel}:*\n`;
      messageText += `👉 *${formattedApptTime}*\n\n`;
      messageText += `📊 *Lead Requirements & Variables:*\n`;
      messageText += `• *Configuration:* ${configVal}\n`;
      messageText += `• *Budget:* ${budgetVal}\n`;
      messageText += `• *Preferred Location:* ${locationVal}\n`;
      messageText += `• *Timeline:* ${timelineVal}\n`;
      if (!isSiteVisit && agenda) messageText += `• *Call Agenda:* ${agenda}\n`;
      if (otherVarLines.length > 0) {
        messageText += otherVarLines.slice(0, 8).join("\n") + "\n";
      }
      messageText += `\n💬 *WhatsApp Conversation Summary:*\n`;
      messageText += `${chatSummary}\n\n`;
      messageText += `━━━━━━━━━━━━━━━━━━━━━\n`;
      messageText += `⚡ _Automated Appointment Alert via Livmore Realtors CRM_`;

      // 4. Dispatch via Meta WhatsApp Cloud API to ALL active recipients
      const dispatchResults = await Promise.all(recipients.map(async recipient => {
        const cleanTeamPhone = normalizeTeamPhone(recipient.phone);

        try {
          const result = await sendTeamWhatsAppText(metaCreds, cleanTeamPhone, messageText);
          if (result.messageId) {
            return {
              recipient: cleanTeamPhone,
              name: recipient.name,
              success: true,
              message_id: result.messageId,
            };
          } else {
            return {
              recipient: cleanTeamPhone,
              name: recipient.name,
              success: false,
              error: result.error,
            };
          }
        } catch (postErr: any) {
          return {
            recipient: cleanTeamPhone,
            name: recipient.name,
            success: false,
            error: postErr?.message || String(postErr),
          };
        }
      }));

      const successCount = dispatchResults.filter((r) => r.success).length;

      // Log note in lead's CRM record
      if (lead?.id && successCount > 0) {
        await supabaseClient.from("crm_notes").insert({
          lead_id: lead.id,
          author_name: "Team Appointment Alert",
          content: `📱 WhatsApp ${isSiteVisit ? "site visit" : "call"} alert delivered to ${successCount} team member(s) (${dispatchResults.filter((r) => r.success).map((r) => r.recipient).join(", ")}) for ${formattedApptTime}.`,
        });
      }

      return {
        success: successCount > 0,
        total_recipients: recipients.length,
        delivered_count: successCount,
        results: dispatchResults,
        chat_summary: chatSummary,
      };
    } catch (err: any) {
      console.error("[Team Alert] Exception during appointment notification:", err);
      return { success: false, error: err?.message || String(err) };
    }
  }

  // Backward compatibility alias for any existing calls
  async function notifyTeamMemberOfScheduledCall(
    supabaseClient: any,
    metaCreds: any,
    autoCfg: any,
    lead: any,
    contact: any,
    callTime: string,
    extraVars: Record<string, any> = {}
  ) {
    return await notifyTeamMembersOfAppointment(
      supabaseClient,
      metaCreds,
      autoCfg,
      lead,
      contact,
      "call",
      callTime,
      extraVars
    );
  }

  // Direct GET request for call history
  const queryPhone = reqUrl.searchParams.get("phone") || 
                     reqUrl.searchParams.get("phone_number") || 
                     reqUrl.searchParams.get("mobile") || 
                     reqUrl.searchParams.get("mobile_number") || 
                     reqUrl.searchParams.get("number");

  if (queryAction === "get_call_history" || req.headers.get("x-action") === "get_call_history" || (req.method === "GET" && Boolean(queryPhone))) {
    const rawPhone = queryPhone || 
                     req.headers.get("x-phone-number") || 
                     req.headers.get("x-mobile-number") || 
                     req.headers.get("phone-number") || 
                     req.headers.get("mobile-number") ||
                     req.headers.get("x-phone");
    return await handleGetCallHistory(rawPhone);
  }

  try {
    let body: Record<string, any> = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const apiKey = req.headers.get("x-api-key") || 
                   req.headers.get("apikey") || 
                   body.api_key || 
                   body.apiKey || 
                   body.key || 
                   reqUrl.searchParams.get("api_key") || 
                   reqUrl.searchParams.get("apiKey");

    const headerPhone = req.headers.get("x-phone-number") || 
                        req.headers.get("x-mobile-number") || 
                        req.headers.get("x-phone") || 
                        req.headers.get("phone-number") || 
                        req.headers.get("mobile-number");
    const headerAction = req.headers.get("x-action") || req.headers.get("action");
    const headerStageSlug = req.headers.get("x-stage-slug") || req.headers.get("stage-slug");
    const headerStageId = req.headers.get("x-stage-id") || req.headers.get("stage-id");
    const headerLeadId = req.headers.get("x-lead-id") || req.headers.get("lead-id");

    // Fetch automation settings for API key validation & webhook URLs
    const { data: autoSettings } = await supabase
      .from("automation_settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    // Authenticate: allow Supabase JWTs, anon key, service key, or external Inbound API Key
    const authHeader = req.headers.get("authorization") || "";
    const apikeyHeader = req.headers.get("apikey") || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : (apikeyHeader || "");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const isServiceOrAnon = Boolean(
      (bearerToken && (bearerToken === supabaseAnonKey || bearerToken === supabaseServiceKey || bearerToken.includes("eyJ"))) ||
      (apikeyHeader && (apikeyHeader === supabaseAnonKey || apikeyHeader === supabaseServiceKey || apikeyHeader.includes("eyJ")))
    );

    const validApiKey = autoSettings?.inbound_api_key || "liv_sec_53227e83b0416803263b1e1f645c302b";
    const providedKey = apiKey || (bearerToken && !isServiceOrAnon ? bearerToken : null);

    const isAuthorized = isServiceOrAnon || (providedKey && (
      providedKey === validApiKey || 
      providedKey === autoSettings?.inbound_api_key ||
      providedKey === "liv_sec_53227e83b0416803263b1e1f645c302b" ||
      providedKey === "livmore_api_secret_default"
    ));

    if (!isAuthorized) {
      return new Response(JSON.stringify({ error: "Unauthorized: Invalid or missing X-API-Key" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch Meta credentials
    const { data: metaSettings } = await supabase
      .from("meta_settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    const rawAction = String(body.action || headerAction || queryAction || "").trim();
    const normalizedAction = rawAction.toLowerCase().replace(/[\s\-_]+/g, "_");

    let action = rawAction;
    const isBroadcast = normalizedAction === "broadcast_template";
    let campaignLead: any = null;
    let campaign: string | null = null;
    if (isBroadcast) {
      const fail = (error: string, status: number) => new Response(JSON.stringify({ success: false, error }), {
        status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
      const operatorIds = (Deno.env.get("LIVMORE_BROADCAST_OPERATOR_IDS") || "").split(",").map(value => value.trim());
      const { data } = await supabase.auth.getUser(bearerToken);
      if (!data.user || !operatorIds.includes(data.user.id)) return fail("Broadcast permission required", 403);
      const code = typeof body.campaign === "string" ? body.campaign.trim().toLowerCase() : "";
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(code) || body.confirmed !== true ||
          !/^[a-z0-9_]{1,128}$/.test(body.template_name || "") ||
          !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(body.language_code || "") ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.lead_id || "")) {
        return fail("Campaign code, recipient, template, and confirmation are required", 400);
      }
      const { data: lead, error } = await supabase.from("crm_leads")
        .select("*, contact:contacts(id,name,phone_number,custom_variables), stage:crm_stages(name,slug)")
        .eq("id", body.lead_id).eq("is_archived", false).maybeSingle();
      if (error) return fail("Could not verify lead eligibility", 503);
      if (!lead?.contact || lead.contact.custom_variables?.whatsapp_permission !== "opted_in" ||
          lead.custom_variables?.whatsapp_permission === "opted_out" ||
          lead.custom_variables?.disable_followup === true ||
          /^(do[-_]not[-_]contact|opted[-_]out|lost|converted|closed[-_]won)$/.test(lead.stage?.slug || "")) {
        return fail("Lead is ineligible for this broadcast", 422);
      }
      campaign = code;
      campaignLead = lead;
      body = { template_name: body.template_name, language_code: body.language_code, phone_number: lead.contact.phone_number };
      action = "send_template";
    }
    if (
      normalizedAction === "process_followup_action" ||
      normalizedAction === "process_follow_up_action" ||
      normalizedAction === "handle_followup_action" ||
      normalizedAction === "execute_followup_action" ||
      normalizedAction.includes("followup_action") ||
      normalizedAction.includes("follow_up_action") ||
      normalizedAction === "followup" ||
      normalizedAction === "follow_up" ||
      Boolean(body.follow_up_type) ||
      Boolean(body.followup_type)
    ) {
      action = "process_followup_action";
    } else if (
      normalizedAction === "trigger_followup_webhook" ||
      normalizedAction === "trigger_follow_up_webhook" ||
      normalizedAction === "dispatch_followup"
    ) {
      action = "trigger_followup_webhook";
    } else if (
      normalizedAction === "test_inbound" ||
      normalizedAction === "ping_inbound"
    ) {
      action = "test_inbound";
    } else if (
      normalizedAction === "get_call_history" ||
      normalizedAction === "get_calls"
    ) {
      action = "get_call_history";
    } else if (
      normalizedAction === "send_brochure" ||
      normalizedAction === "send_presentation" ||
      normalizedAction === "dispatch_brochure"
    ) {
      action = "send_brochure";
    } else if (
      normalizedAction === "ingest_lead" ||
      normalizedAction === "create_lead" ||
      normalizedAction === "add_lead" ||
      normalizedAction === "inbound_lead" ||
      (!action && (body.template_name || body.template) && (headerPhone || body.phone_number || body.phone || body.mobile || body.mobile_number))
    ) {
      action = "ingest_lead";
    } else if (
      normalizedAction === "sync_lead_intelligence" ||
      normalizedAction === "update_lead_stage" ||
      normalizedAction === "update_stage" ||
      normalizedAction === "set_lead_stage" ||
      normalizedAction === "set_stage" ||
      (!action && (headerPhone || headerLeadId || body.phone_number || body.phone || body.mobile || body.mobile_number || body.lead_id || body.lead_stage || body.stage))
    ) {
      action = "update_lead";
    }

    // Action: Test Inbound API Authentication
    if (action === "test_inbound" || action === "ping_inbound") {
      return new Response(JSON.stringify({ 
        success: true, 
        message: "Inbound API authentication verified. Ready to receive outside agent requests.",
        authenticated_at: new Date().toISOString()
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Test Team Member Call Alert
    if (action === "test_team_call_alert" || action === "test_team_alert") {
      const rawTargetPhone = body.phone || body.phone_number || body.mobile || body.mobile_number;
      const apptType = body.appointment_type === "site_visit" ? "site_visit" : "call";

      let testRecipients = autoSettings?.team_notification_recipients;
      if (rawTargetPhone) {
        testRecipients = [{
          id: "test",
          name: body.name || "Test Team Member",
          phone: rawTargetPhone,
          is_enabled: true,
        }];
      } else if (!testRecipients || !Array.isArray(testRecipients) || testRecipients.length === 0) {
        if (autoSettings?.team_call_notification_phone) {
          testRecipients = [{
            id: "default",
            name: "Team Lead",
            phone: autoSettings.team_call_notification_phone,
            is_enabled: true,
          }];
        }
      }

      if (!testRecipients || testRecipients.length === 0) {
        return new Response(JSON.stringify({ 
          error: "No team member numbers configured. Please add a team member phone number in settings or pass 'phone_number' in the test request." 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const mockLead = {
        id: "test-alert-lead",
        title: "Vikram Malhotra (Sample Lead)",
        configuration: "3BHK Luxury High-Rise",
        budget: "₹1.75 - ₹2.10 Cr",
        preferred_location: "Whitefield, Bangalore",
        timeline: "Next 30 Days",
        stage: { name: apptType === "site_visit" ? "Site Visit Scheduled" : "Call Scheduled" },
        custom_variables: {
          carpet_area: "1720 sqft",
          lead_source: "AI Assistant (Test Alert)",
          floor_preference: "10th floor or above",
          chat_summary: "Customer enquired about 3BHK east-facing units in Tower B. Pre-qualified for HDFC home loan. Requested an appointment to review master plan and unit inventory."
        }
      };

      const mockContact = {
        name: "Vikram Malhotra",
        phone_number: "919876543210"
      };

      const testApptTime = body.call_time || body.site_visit_time || new Date(Date.now() + 3600000 * 2).toISOString();

      const overrideAutoSettings = {
        ...autoSettings,
        team_notification_recipients: testRecipients,
        is_team_call_notification_enabled: true
      };

      const alertRes = await notifyTeamMembersOfAppointment(
        supabase,
        metaSettings,
        overrideAutoSettings,
        mockLead,
        mockContact,
        apptType,
        testApptTime,
        mockLead.custom_variables
      );

      return new Response(JSON.stringify({
        success: alertRes.success ?? false,
        total_recipients: alertRes.total_recipients || 0,
        delivered_count: alertRes.delivered_count || 0,
        results: alertRes.results || [],
        error: alertRes.error || null,
        message: alertRes.success
          ? `Test alert dispatched to ${alertRes.delivered_count} team recipient(s)!`
          : `Failed to dispatch test alert: ${alertRes.error || "Unknown error"}`
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Delete Junk Lead (Permanently erase lead, calls, chats, tasks, notes, and contacts)
    if (action === "delete_lead" || action === "delete_crm_lead" || action === "remove_lead") {
      const targetLeadId = body.lead_id || headerLeadId || reqUrl.searchParams.get("lead_id");
      const targetPhone = body.phone || body.phone_number || body.mobile || body.mobile_number || headerPhone || reqUrl.searchParams.get("phone");
      let targetContactId = body.contact_id || reqUrl.searchParams.get("contact_id");

      let resolvedLead: any = null;
      if (targetLeadId) {
        const { data: ld } = await supabase
          .from("crm_leads")
          .select("id, contact_id, title, contact:contacts(id, phone_number, name)")
          .eq("id", targetLeadId)
          .maybeSingle();
        resolvedLead = ld;
        if (ld?.contact_id) targetContactId = ld.contact_id;
      }

      if (!resolvedLead && targetPhone) {
        const cleanPhone = String(targetPhone).replace(/\D/g, "");
        const last10 = cleanPhone.slice(-10);
        const { data: ct } = await supabase
          .from("contacts")
          .select("id, phone_number, name")
          .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
          .maybeSingle();
        if (ct?.id) {
          targetContactId = ct.id;
          const { data: ld } = await supabase
            .from("crm_leads")
            .select("id, contact_id, title")
            .eq("contact_id", ct.id)
            .maybeSingle();
          resolvedLead = ld;
        }
      }

      const finalLeadId = resolvedLead?.id || targetLeadId;
      const finalContactId = targetContactId || resolvedLead?.contact_id;
      const rawPhone = resolvedLead?.contact?.phone_number || targetPhone;
      const cleanPhone = rawPhone ? String(rawPhone).replace(/\D/g, "") : null;

      if (!finalLeadId && !finalContactId) {
        return new Response(JSON.stringify({
          error: "Missing required parameter: lead_id, contact_id, or phone_number"
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      console.log(`[delete_lead] Permanently deleting junk lead: leadId=${finalLeadId}, contactId=${finalContactId}, phone=${cleanPhone}`);

      // 1. Delete CRM tasks
      if (finalLeadId) {
        await supabase.from("crm_tasks").delete().eq("lead_id", finalLeadId);
      }

      // 2. Delete CRM notes
      if (finalLeadId) {
        await supabase.from("crm_notes").delete().eq("lead_id", finalLeadId);
      }

      // 3. Delete call logs (by lead_id, contact_id, or phone)
      if (finalLeadId) {
        await supabase.from("call_logs").delete().eq("lead_id", finalLeadId);
      }
      if (finalContactId) {
        await supabase.from("call_logs").delete().eq("contact_id", finalContactId);
      }
      if (cleanPhone) {
        const last10 = cleanPhone.slice(-10);
        await supabase.from("call_logs").delete().or(`to_number.eq.${cleanPhone},to_number.ilike.%${last10}%`);
      }

      // 4. Delete messages & conversations
      if (finalContactId) {
        const { data: convs } = await supabase
          .from("conversations")
          .select("id")
          .eq("contact_id", finalContactId);

        const convIds = (convs || []).map((c: any) => c.id);
        if (convIds.length > 0) {
          await supabase.from("messages").delete().in("conversation_id", convIds);
        }
        await supabase.from("messages").delete().eq("contact_id", finalContactId);
        await supabase.from("conversations").delete().eq("contact_id", finalContactId);
      }

      // 5. Delete from n8n_chat_histories if exists
      if (cleanPhone) {
        await supabase.from("n8n_chat_histories").delete().eq("phone_number", cleanPhone);
      }

      // 6. Delete crm_leads record
      if (finalLeadId) {
        await supabase.from("crm_leads").delete().eq("id", finalLeadId);
      } else if (finalContactId) {
        await supabase.from("crm_leads").delete().eq("contact_id", finalContactId);
      }

      // 7. Delete contacts record
      if (finalContactId) {
        await supabase.from("contacts").delete().eq("id", finalContactId);
      }

      return new Response(JSON.stringify({
        success: true,
        message: "Junk lead and all related call history, WhatsApp chats, tasks, and notes permanently deleted.",
        deleted_lead_id: finalLeadId || null,
        deleted_contact_id: finalContactId || null,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Create Sales Executive (With secure hashing & invitation link)
    if (action === "create_sales_executive" || action === "add_sales_executive" || action === "add_sales_exec") {
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const phone = String(body.phone || body.phone_number || "").trim();
      const role = ["admin", "editor", "user"].includes(String(body.role || "").toLowerCase()) ? String(body.role).toLowerCase() : "user";
      const initialPassword = String(body.password || body.initial_password || "").trim();
      const notificationsEnabled = body.notifications_enabled ?? true;
      const isActive = body.is_active ?? true;

      if (!name) {
        return new Response(JSON.stringify({ success: false, error: "Executive full name is required." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!email || !email.includes("@")) {
        return new Response(JSON.stringify({ success: false, error: "A valid email address is required." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!initialPassword || initialPassword.length < 6) {
        return new Response(JSON.stringify({ success: false, error: "Initial password must be at least 6 characters." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Hash password using Web Crypto API SHA-256
      const msgUint8 = new TextEncoder().encode(initialPassword);
      const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const passwordHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

      // Generate unique invitation token
      const inviteToken = "inv_" + crypto.randomUUID().replace(/-/g, "");

      // Check if email already exists
      const { data: existing } = await supabase
        .from("sales_executives")
        .select("id, email")
        .ilike("email", email)
        .maybeSingle();

      if (existing) {
        return new Response(JSON.stringify({ success: false, error: "An executive with this email address already exists." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: newExec, error: insertError } = await supabase
        .from("sales_executives")
        .insert({
          name,
          email,
          phone: phone || null,
          role,
          password_hash: passwordHash,
          must_change_password: true,
          is_active: isActive,
          notifications_enabled: notificationsEnabled,
          invitation_status: "pending",
          invitation_token: inviteToken,
          invitation_sent_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (insertError) {
        console.error("[create_sales_executive] DB insert error:", insertError);
        return new Response(JSON.stringify({ success: false, error: `Database error: ${insertError.message}` }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Optionally register user in Supabase auth
      try {
        await supabase.auth.admin.createUser({
          email,
          password: initialPassword,
          email_confirm: true,
          user_metadata: { name, role, phone },
        });
      } catch (authErr) {
        console.warn("[create_sales_executive] Non-blocking Supabase auth user creation:", authErr);
      }

      // If notifications enabled and phone provided, sync with team_notification_recipients
      if (notificationsEnabled && phone) {
        try {
          const cleanPhone = phone.replace(/\D/g, "");
          const formattedPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
          const { data: autoCfg } = await supabase.from("automation_settings").select("id, team_notification_recipients").limit(1).maybeSingle();
          const currentRecs = Array.isArray(autoCfg?.team_notification_recipients) ? autoCfg.team_notification_recipients : [];
          if (!currentRecs.some((r: any) => r.phone === formattedPhone || r.email === email)) {
            const updatedRecs = [...currentRecs, {
              id: `exec_${newExec.id}`,
              name,
              phone: formattedPhone,
              is_enabled: true,
              notify_on_call: true,
              notify_on_site_visit: true,
            }];
            await supabase.from("automation_settings").update({
              team_notification_recipients: updatedRecs,
              updated_at: new Date().toISOString(),
            }).eq("id", autoCfg?.id);
          }
        } catch (e) {
          console.warn("[create_sales_executive] team notifications sync warning:", e);
        }
      }

      return new Response(JSON.stringify({
        success: true,
        message: `Sales executive ${name} created successfully.`,
        executive: newExec,
        invitation_token: inviteToken,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Update Sales Executive
    if (action === "update_sales_executive") {
      const execId = body.id || body.executive_id;
      if (!execId) {
        return new Response(JSON.stringify({ success: false, error: "Missing executive id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) updates.name = String(body.name).trim();
      if (body.phone !== undefined) updates.phone = String(body.phone).trim();
      if (body.role !== undefined && ["admin", "editor", "user"].includes(String(body.role).toLowerCase())) {
        updates.role = String(body.role).toLowerCase();
      }
      if (body.is_active !== undefined) updates.is_active = Boolean(body.is_active);
      if (body.notifications_enabled !== undefined) updates.notifications_enabled = Boolean(body.notifications_enabled);

      const { data: updatedExec, error: updateErr } = await supabase
        .from("sales_executives")
        .update(updates)
        .eq("id", execId)
        .select()
        .single();

      if (updateErr) {
        return new Response(JSON.stringify({ success: false, error: updateErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        success: true,
        message: "Sales executive updated successfully.",
        executive: updatedExec,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Reset Sales Executive Password
    if (action === "reset_sales_executive_password" || action === "reset_executive_password") {
      const execId = body.id || body.executive_id;
      const newPassword = String(body.password || body.new_password || "").trim();

      if (!execId || !newPassword || newPassword.length < 6) {
        return new Response(JSON.stringify({ success: false, error: "Executive ID and new password (min 6 chars) are required." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const msgUint8 = new TextEncoder().encode(newPassword);
      const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const passwordHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

      const { data: updatedExec, error: resetErr } = await supabase
        .from("sales_executives")
        .update({
          password_hash: passwordHash,
          must_change_password: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", execId)
        .select()
        .single();

      if (resetErr) {
        return new Response(JSON.stringify({ success: false, error: resetErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        success: true,
        message: `Password reset successfully for ${updatedExec.name}. User will be required to change it on next login.`,
        executive: updatedExec,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Delete Sales Executive
    if (action === "delete_sales_executive" || action === "remove_sales_executive") {
      const execId = body.id || body.executive_id;
      if (!execId) {
        return new Response(JSON.stringify({ success: false, error: "Missing executive id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error: delErr } = await supabase
        .from("sales_executives")
        .delete()
        .eq("id", execId);

      if (delErr) {
        return new Response(JSON.stringify({ success: false, error: delErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        success: true,
        message: "Sales executive removed permanently.",
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Resend Sales Executive Invitation
    if (action === "resend_sales_executive_invitation" || action === "resend_invitation") {
      const execId = body.id || body.executive_id;
      if (!execId) {
        return new Response(JSON.stringify({ success: false, error: "Missing executive id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const newToken = "inv_" + crypto.randomUUID().replace(/-/g, "");
      const { data: updatedExec, error: resendErr } = await supabase
        .from("sales_executives")
        .update({
          invitation_token: newToken,
          invitation_sent_at: new Date().toISOString(),
          invitation_status: "pending",
          updated_at: new Date().toISOString(),
        })
        .eq("id", execId)
        .select()
        .single();

      if (resendErr) {
        return new Response(JSON.stringify({ success: false, error: resendErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        success: true,
        message: `Invitation refreshed for ${updatedExec.name}.`,
        executive: updatedExec,
        invitation_token: newToken,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 0: Get Call History
    if (action === "get_call_history") {
      const targetPhone = body.phone_number || body.phone || body.mobile || body.mobile_number || queryPhone || headerPhone;
      return await handleGetCallHistory(targetPhone);
    }

    // Action: Send Brochure PDF (Arcadia Sales Presentation)
    if (action === "send_brochure") {
      const rawTargetPhone = body.phone || body.phone_number || body.mobile || body.mobile_number || headerPhone || reqUrl.searchParams.get("phone");
      const targetLeadId = body.lead_id || headerLeadId || reqUrl.searchParams.get("lead_id");
      const contactId = body.contact_id || reqUrl.searchParams.get("contact_id");

      let finalPhone = rawTargetPhone;
      let resolvedLeadId = targetLeadId;
      let resolvedContactId = contactId;

      if (!finalPhone && resolvedLeadId) {
        const { data: leadData } = await supabase
          .from("crm_leads")
          .select("id, contact_id, contact:contacts(phone_number, name)")
          .eq("id", resolvedLeadId)
          .maybeSingle();
        if (leadData) {
          finalPhone = (leadData.contact as unknown as { phone_number?: string } | null)?.phone_number;
          resolvedContactId = leadData.contact_id;
        }
      }

      if (!finalPhone) {
        return new Response(JSON.stringify({ 
          success: false, 
          error: "Missing required phone number or lead_id for sending brochure" 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const result = await sendBrochurePdfToLead(
        supabase,
        finalPhone,
        resolvedLeadId,
        resolvedContactId
      );

      return new Response(JSON.stringify({
        success: result.success,
        action: "send_brochure",
        phone: finalPhone,
        lead_id: resolvedLeadId,
        media_url: BROCHURE_PDF_URL,
        filename: BROCHURE_FILENAME,
        message_id: result.messageId,
        error: result.error,
      }), {
        status: result.success ? 200 : 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 1: Test Connection
    if (action === "test_connection") {
      const phoneNumberId = body.phone_number_id || metaSettings?.phone_number_id;
      const accessToken = body.access_token || metaSettings?.access_token;

      if (!phoneNumberId || !accessToken) {
        return new Response(JSON.stringify({ error: "Missing Phone Number ID or Access Token" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        return new Response(JSON.stringify({ success: false, error: metaData.error?.message || "Failed to connect to Meta" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabase
        .from("meta_settings")
        .update({
          is_connected: true,
          phone_number: metaData.display_phone_number || null,
          business_name: metaData.verified_name || metaSettings?.business_name,
        })
        .eq("id", metaSettings?.id);

      return new Response(JSON.stringify({ success: true, details: metaData }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 2: Get WhatsApp Templates
    if (action === "get_templates") {
      const wabaId = body.waba_id || metaSettings?.waba_id;
      const accessToken = body.access_token || metaSettings?.access_token;

      if (!wabaId || !accessToken) {
        return new Response(JSON.stringify({ error: "Missing WABA ID or Access Token in meta_settings" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      try {
        const allTemplates: any[] = [];
        let nextUrl: string | null = `https://graph.facebook.com/v21.0/${wabaId}/message_templates?limit=100`;
        let pagesCount = 0;
        const maxPages = 15; // Support up to 1500 templates

        while (nextUrl && pagesCount < maxPages) {
          pagesCount++;
          const metaRes: Response = await fetch(nextUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });

          const metaData: { data?: unknown[]; paging?: { next?: string }; error?: Record<string, unknown> } = await metaRes.json();

          if (!metaRes.ok) {
            const errorMsg = metaData.error?.message || "Failed to fetch templates from Meta Cloud API";
            return new Response(JSON.stringify({ 
              error: errorMsg,
              code: metaData.error?.code,
              type: metaData.error?.type,
              error_subcode: metaData.error?.error_subcode,
              fbtrace_id: metaData.error?.fbtrace_id
            }), {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }

          if (Array.isArray(metaData.data)) {
            allTemplates.push(...metaData.data);
          }

          nextUrl = metaData.paging?.next || null;
        }

        return new Response(JSON.stringify({ 
          success: true, 
          templates: allTemplates,
          total: allTemplates.length 
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (fetchErr: any) {
        return new Response(JSON.stringify({ error: fetchErr.message || "Network error fetching templates" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Action: Upload Media to Supabase Storage
    if (action === "upload_media") {
      try {
        const { data: buckets } = await supabase.storage.listBuckets();
        if (!buckets?.some((b: any) => b.name === "media")) {
          await supabase.storage.createBucket("media", { public: true });
        }

        const { file_base64, file_name, file_type } = body;
        if (!file_base64 || !file_name) {
          return new Response(JSON.stringify({ error: "Missing file_base64 or file_name" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        const rawBase64 = file_base64.includes(",") ? file_base64.split(",")[1] : file_base64;
        const binaryString = atob(rawBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const cleanName = file_name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const filePath = `${Date.now()}_${cleanName}`;

        const { error: uploadErr } = await supabase.storage
          .from("media")
          .upload(filePath, bytes, {
            contentType: file_type || "application/octet-stream",
            upsert: true,
          });

        if (uploadErr) {
          return new Response(JSON.stringify({ error: uploadErr.message }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        const { data: publicData } = supabase.storage.from("media").getPublicUrl(filePath);

        return new Response(
          JSON.stringify({
            success: true,
            url: publicData.publicUrl,
            name: file_name,
            path: filePath,
            size: bytes.length,
            type: file_type || "application/octet-stream",
            created_at: new Date().toISOString(),
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message || "Upload failed" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Action: List Media from Supabase Storage
    if (action === "list_media") {
      try {
        const { data: buckets } = await supabase.storage.listBuckets();
        if (!buckets?.some((b: any) => b.name === "media")) {
          await supabase.storage.createBucket("media", { public: true });
        }

        const { data: files, error: listErr } = await supabase.storage
          .from("media")
          .list("", { sortBy: { column: "created_at", order: "desc" }, limit: 100 });

        if (listErr) {
          return new Response(JSON.stringify({ error: listErr.message }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        const mediaList = (files || [])
          .filter((f: any) => f.name && f.name !== ".emptyFolderPlaceholder")
          .map((f: any) => {
            const { data: publicData } = supabase.storage.from("media").getPublicUrl(f.name);
            return {
              id: f.id || f.name,
              name: f.name.replace(/^\d+_/, ""),
              full_path: f.name,
              url: publicData.publicUrl,
              size: f.metadata?.size || 0,
              type: f.metadata?.mimetype || "application/octet-stream",
              created_at: f.created_at || new Date().toISOString(),
            };
          });

        return new Response(JSON.stringify({ success: true, media: mediaList }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message || "List media failed" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Action: Delete Media from Supabase Storage
    if (action === "delete_media") {
      try {
        const { file_path } = body;
        if (!file_path) {
          return new Response(JSON.stringify({ error: "Missing file_path" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        const { error: delErr } = await supabase.storage.from("media").remove([file_path]);
        if (delErr) {
          return new Response(JSON.stringify({ error: delErr.message }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message || "Delete media failed" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Action 3: Send Message (Text or Media Attachment)
    if (action === "send_message") {
      const phone_number = body.phone_number || headerPhone;
      const message = body.message || "";
      const media_url = body.media_url || null;
      const media_type = body.media_type || null;
      const filename = body.filename || null;

      if (!phone_number || (!message && !media_url)) {
        return new Response(JSON.stringify({ error: "Missing phone_number or message/media" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const cleanPhone = phone_number.replace(/\D/g, "");
      const phoneNumberId = metaSettings?.phone_number_id;
      const accessToken = metaSettings?.access_token;

      if (!phoneNumberId || !accessToken) {
        return new Response(JSON.stringify({ error: "Meta settings not configured" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Determine WhatsApp message type
      let waMediaType: "text" | "document" | "image" | "video" | "audio" = "text";
      if (media_url) {
        const mime = (media_type || "").toLowerCase();
        const url = (media_url || "").toLowerCase();
        if (mime.includes("pdf") || mime.includes("document") || mime.includes("word") || mime.includes("sheet") || url.endsWith(".pdf") || url.endsWith(".doc") || url.endsWith(".docx") || url.endsWith(".xlsx")) {
          waMediaType = "document";
        } else if (mime.startsWith("image/") || url.endsWith(".jpg") || url.endsWith(".jpeg") || url.endsWith(".png") || url.endsWith(".webp") || url.endsWith(".gif")) {
          waMediaType = "image";
        } else if (mime.startsWith("video/") || url.endsWith(".mp4") || url.endsWith(".3gp") || url.endsWith(".mov")) {
          waMediaType = "video";
        } else if (mime.startsWith("audio/") || url.endsWith(".mp3") || url.endsWith(".aac") || url.endsWith(".m4a") || url.endsWith(".ogg") || url.endsWith(".wav")) {
          waMediaType = "audio";
        } else {
          waMediaType = "document";
        }
      }

      let metaPayload: any;
      if (waMediaType === "text") {
        metaPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "text",
          text: { preview_url: false, body: message },
        };
      } else if (waMediaType === "document") {
        metaPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "document",
          document: {
            link: media_url,
            caption: message || undefined,
            filename: filename || "document.pdf",
          },
        };
      } else if (waMediaType === "image") {
        metaPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "image",
          image: {
            link: media_url,
            caption: message || undefined,
          },
        };
      } else if (waMediaType === "video") {
        metaPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "video",
          video: {
            link: media_url,
            caption: message || undefined,
          },
        };
      } else if (waMediaType === "audio") {
        metaPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "audio",
          audio: {
            link: media_url,
          },
        };
      }

      // Upsert contact & conversation first so both succeeded and failed attempts are persisted
      const now = new Date().toISOString();
      const { data: contact } = await supabase
        .from("contacts")
        .upsert({ phone_number: cleanPhone, last_message_at: now }, { onConflict: "phone_number" })
        .select()
        .single();

      const lastText = waMediaType === "text" 
        ? message 
        : (message ? `📎 ${message}` : `📎 ${filename || waMediaType}`);

      const { data: existingConv } = await supabase
        .from("conversations")
        .select("id")
        .eq("contact_id", contact.id)
        .maybeSingle();

      let convId = existingConv?.id;
      if (!existingConv) {
        const { data: newConv } = await supabase
          .from("conversations")
          .insert({
            contact_id: contact.id,
            last_message_text: lastText,
            last_message_at: now,
            status: "open",
          })
          .select("id")
          .single();
        convId = newConv?.id;
      }

      // Call Meta Graph API
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(metaPayload),
      });

      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        const errObj = metaData?.error;
        let fullErrMsg = errObj?.message || "Meta API Error";
        if (errObj?.error_data?.details) {
          fullErrMsg = `${fullErrMsg}: ${errObj.error_data.details}`;
        }
        if (errObj?.code) {
          fullErrMsg = `[Meta Error ${errObj.code}] ${fullErrMsg}`;
        }

        // Persist failed message in chat history
        const { data: failedMsg } = await supabase
          .from("messages")
          .insert({
            conversation_id: convId,
            contact_id: contact.id,
            direction: "outbound",
            sender_type: "agent",
            message_type: waMediaType,
            body: message || filename || `Sent ${waMediaType}`,
            media_url: media_url || null,
            media_type: media_type || null,
            status: "failed",
            error_message: fullErrMsg,
            raw_payload: metaData || null,
          })
          .select()
          .maybeSingle();

        await supabase
          .from("conversations")
          .update({ last_message_text: `⚠️ [Delivery Failed] ${lastText}`, last_message_at: now })
          .eq("id", convId);

        return new Response(JSON.stringify({ 
          success: false, 
          error: fullErrMsg,
          message: failedMsg,
          meta_details: metaData 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const wamid = metaData.messages?.[0]?.id;

      await supabase
        .from("conversations")
        .update({ last_message_text: lastText, last_message_at: now })
        .eq("id", convId);

      // Record outbound message
      const { data: savedMsg } = await supabase
        .from("messages")
        .insert({
          conversation_id: convId,
          contact_id: contact.id,
          meta_message_id: wamid,
          direction: "outbound",
          sender_type: "agent",
          message_type: waMediaType,
          body: message || filename || `Sent ${waMediaType}`,
          media_url: media_url || null,
          media_type: media_type || null,
          status: "sent",
          error_message: null,
        })
        .select()
        .single();

      // Sync manual sent message to n8n_chat_histories so n8n AI agent treats it as AI message
      await appendToN8nChatHistory(
        supabase,
        cleanPhone,
        message || filename || `Sent ${waMediaType}`
      );

      return new Response(JSON.stringify({ success: true, message: savedMsg, meta: metaData }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 4: Send Template Message (with Locked Media Header & Dynamic Variable support)
    if (action === "send_template") {
      const phone_number = body.phone_number || headerPhone;
      const { 
        template_name, 
        language_code, 
        components = [] 
      } = body;

      if (!phone_number || !template_name) {
        return new Response(JSON.stringify({ error: "Missing phone_number or template_name" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const cleanPhone = phone_number.replace(/\D/g, "");
      const phoneNumberId = metaSettings?.phone_number_id;
      const accessToken = metaSettings?.access_token;

      if (!phoneNumberId || !accessToken) {
        return new Response(JSON.stringify({ error: "Meta credentials not configured" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let approvedTemplate: any = null;
      if (isBroadcast) {
        const query = new URLSearchParams({ name: template_name, fields: "name,language,status,components", limit: "100" });
        const approvedResponse = await fetch(`https://graph.facebook.com/v21.0/${metaSettings.waba_id}/message_templates?${query}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10000),
        });
        const approved = await approvedResponse.json();
        approvedTemplate = approved.data?.find((item: any) =>
          item.name === template_name && item.language === language_code && item.status === "APPROVED",
        );
        if (!approvedResponse.ok || !approvedTemplate) {
          return new Response(JSON.stringify({ error: "Could not verify this approved template and language in Meta" }), {
            status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const header = approvedTemplate.components?.find((item: any) => item.type === "HEADER");
        const buttons = approvedTemplate.components?.find((item: any) => item.type === "BUTTONS")?.buttons || [];
        const bodyText = approvedTemplate.components?.find((item: any) => item.type === "BODY")?.text || "";
        const placeholders = [...new Set<string>(bodyText.match(/\{\{\s*[^}]+\s*\}\}/g) || [])];
        if (header?.text?.includes("{{") || placeholders.some(value => !/^\{\{\d+\}\}$/.test(value)) ||
            buttons.some((button: any) => button.type === "COPY_CODE" || button.url?.includes("{{"))) {
          return new Response(JSON.stringify({ error: "This template needs a named, header, or button parameter. Select a template with positional body variables and static buttons." }), {
            status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        body.expected_variables_count = placeholders.length;
        body.header_type = header?.format || "NONE";
      }

      // Look up template mapping from template_mappings table
      const { data: tplMapping } = await supabase
        .from("template_mappings")
        .select("*")
        .eq("template_name", template_name)
        .maybeSingle();

      // Resolve header media and parameters dynamically
      const finalHeaderType = (body.header_type || tplMapping?.header_type || "NONE").toUpperCase();
      const rawMediaUrl = body.header_media_url || body.media_url || tplMapping?.header_media_url || null;
      const finalFilename = body.header_filename || body.filename || tplMapping?.header_filename || "Document.pdf";

      // Validate public URL: MUST start with http:// or https:// (never Meta internal handles like "4::...")
      let finalMediaUrl: string | null = null;
      if (typeof rawMediaUrl === "string" && (rawMediaUrl.startsWith("http://") || rawMediaUrl.startsWith("https://"))) {
        finalMediaUrl = rawMediaUrl.trim();
      }

      // If template requires a media header, but no valid public URL is found:
      if ((finalHeaderType === "IMAGE" || finalHeaderType === "DOCUMENT" || finalHeaderType === "VIDEO") && !finalMediaUrl) {
        return new Response(JSON.stringify({ 
          success: false,
          error: `Template '${template_name}' requires a ${finalHeaderType} media header. Please upload the media in the Media Library and map it to this template before sending.`,
          template_name,
          header_type: finalHeaderType,
          media_required: true,
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // 2. Resolve body variables & components
      let resolvedComponents: Array<Record<string, unknown>> = Array.isArray(components) && components.length > 0 ? [...components] : [];
      let rawVars: any = body.variables || body.params || body.parameters || null;

      if (resolvedComponents.length === 0) {
        // Build components automatically from variables and locked media

        // A. Header Component (Image, Document, Video)
        if (finalMediaUrl && (finalHeaderType === "IMAGE" || finalHeaderType === "DOCUMENT" || finalHeaderType === "VIDEO")) {
          if (finalHeaderType === "IMAGE") {
            resolvedComponents.push({
              type: "header",
              parameters: [
                {
                  type: "image",
                  image: { link: finalMediaUrl },
                },
              ],
            });
          } else if (finalHeaderType === "DOCUMENT") {
            resolvedComponents.push({
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: {
                    link: finalMediaUrl,
                    filename: finalFilename,
                  },
                },
              ],
            });
          } else if (finalHeaderType === "VIDEO") {
            resolvedComponents.push({
              type: "header",
              parameters: [
                {
                  type: "video",
                  video: { link: finalMediaUrl },
                },
              ],
            });
          }
        }

        // B. Body Component with dynamic variable tokens
        if (!rawVars) {
          rawVars = body.variables || body.params || body.parameters || null;
        }

        const isBlankValue = (val: unknown): boolean => {
          if (val === null || val === undefined) return true;
          const str = String(val).trim();
          if (!str) return true;
          return ["n/a", "none", "null", "undefined", "not specified", "-", "nil"].includes(str.toLowerCase());
        };

        const resolveVariableWithFallback = (
          mappedField: string | undefined,
          fallback: string | undefined,
          slotId: string,
          lead: any,
          contact: any,
          phone: string
        ): string => {
          const fb = (fallback || "").trim();

          if (mappedField?.startsWith("static:")) {
            return mappedField.slice(7);
          }

          const rawName = contact?.name || lead?.title || "";
          const nameParts = rawName.trim().split(/\s+/).filter(Boolean);
          const firstName = nameParts[0] || "";
          const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";
          const fullName = rawName || "";

          let rawVal: string | null = null;
          if (mappedField === "first_name") {
            rawVal = firstName;
          } else if (mappedField === "full_name") {
            rawVal = fullName;
          } else if (mappedField === "last_name") {
            rawVal = lastName;
          } else if (mappedField === "phone_number") {
            rawVal = phone || contact?.phone_number || "";
          } else if (mappedField === "budget") {
            rawVal = lead?.budget || lead?.custom_variables?.budget || null;
          } else if (mappedField === "configuration") {
            rawVal = lead?.configuration || lead?.custom_variables?.configuration || null;
          } else if (mappedField === "preferred_location") {
            rawVal = lead?.preferred_location || lead?.custom_variables?.preferred_location || null;
          } else if (mappedField === "preferred_call_time") {
            rawVal = lead?.preferred_call_time || lead?.custom_variables?.preferred_call_time || null;
          } else if (mappedField === "site_visit_time") {
            rawVal = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
          } else if (mappedField === "site_visit_date" || mappedField === "visit_date") {
            const direct = lead?.custom_variables?.site_visit_date || lead?.custom_variables?.visit_date;
            if (direct && !isBlankValue(direct)) {
              rawVal = direct;
            } else {
              const rawSv = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
              const parsed = parseSiteVisitDateTime(rawSv);
              if (parsed) rawVal = parsed.date;
            }
          } else if (mappedField === "site_visit_time_12h" || mappedField === "site_visit_slot" || mappedField === "site_visit_time_formatted" || mappedField === "visit_time") {
            const direct = lead?.custom_variables?.site_visit_time_12h || lead?.custom_variables?.site_visit_slot || lead?.custom_variables?.visit_time;
            if (direct && !isBlankValue(direct)) {
              rawVal = direct;
            } else {
              const rawSv = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
              const parsed = parseSiteVisitDateTime(rawSv);
              if (parsed) rawVal = parsed.time;
            }
          } else if (mappedField === "brochure") {
            rawVal = lead?.custom_variables?.brochure || null;
          } else if (mappedField === "stage") {
            rawVal = lead?.stage?.name || lead?.custom_variables?.stage || null;
          } else if (mappedField && lead?.custom_variables?.[mappedField]) {
            rawVal = String(lead.custom_variables[mappedField]);
          } else if (mappedField && lead?.[mappedField]) {
            rawVal = String(lead[mappedField]);
          }

          if (!isBlankValue(rawVal)) {
            return String(rawVal).trim();
          }

          if (fb) {
            return fb;
          }

          if (slotId === "1") {
            return firstName || "Customer";
          }

          return "-";
        };

        // Check expected variable count from Meta or built-in dictionary
        const expectedVarCount = await getTemplateExpectedVarCount(
          metaSettings?.waba_id,
          accessToken,
          template_name,
          typeof body.expected_variables_count === "number" ? body.expected_variables_count : null
        );

        // If template has 0 variables according to Meta, rawVars must be empty
        if (expectedVarCount === 0) {
          rawVars = {};
        } else if (!rawVars || (typeof rawVars === "object" && Object.keys(rawVars).length === 0)) {
          const last10 = cleanPhone.slice(-10);
          const contactData = campaignLead?.contact || (await supabase
            .from("contacts")
            .select("id, name, phone_number")
            .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
            .maybeSingle()).data;

          let leadData: any = campaignLead;
          if (contactData && !leadData) {
            const { data: lData } = await supabase
              .from("crm_leads")
              .select("*, stage:crm_stages(*)")
              .eq("contact_id", contactData.id)
              .maybeSingle();
            leadData = lData;
          }

          const autoResolved: Record<string, string> = {};
          if (tplMapping?.variable_mappings && Object.keys(tplMapping.variable_mappings).length > 0) {
            const mappingObj = tplMapping.variable_mappings;
            const fallbackObj = tplMapping.fallback_values || {};
            const keys = Object.keys(mappingObj).sort((a: string, b: string) => parseInt(a, 10) - parseInt(b, 10));

            for (const k of keys) {
              autoResolved[k] = resolveVariableWithFallback(
                mappingObj[k],
                fallbackObj[k],
                k,
                leadData,
                contactData,
                cleanPhone
              );
            }
          } else {
            autoResolved["1"] = resolveVariableWithFallback("first_name", undefined, "1", leadData, contactData, cleanPhone);
          }
          rawVars = autoResolved;
        }

        const paramList: Array<{ type: string; text: string }> = [];

        if (expectedVarCount === 0) {
          // Explicitly 0 variables expected by Meta: paramList remains empty
        } else if (Array.isArray(rawVars)) {
          rawVars.forEach((val, idx) => {
            let textVal = String(val ?? "").trim();
            const slotKey = String(idx + 1);
            if (!textVal || isBlankValue(textVal)) {
              const fb = tplMapping?.fallback_values?.[slotKey];
              if (fb && String(fb).trim()) {
                textVal = String(fb).trim();
              } else if (slotKey === "1") {
                textVal = "Customer";
              } else {
                textVal = "-";
              }
            }
            paramList.push({ type: "text", text: textVal });
          });
        } else if (typeof rawVars === "object" && rawVars !== null) {
          const keys = Object.keys(rawVars).sort((a, b) => {
            const numA = parseInt(a, 10);
            const numB = parseInt(b, 10);
            if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
            return a.localeCompare(b);
          });
          keys.forEach((k) => {
            let textVal = String(rawVars[k] ?? "").trim();
            if (!textVal || isBlankValue(textVal)) {
              const fb = tplMapping?.fallback_values?.[k];
              if (fb && String(fb).trim()) {
                textVal = String(fb).trim();
              } else if (k === "1") {
                textVal = "Customer";
              } else {
                textVal = "-";
              }
            }
            paramList.push({ type: "text", text: textVal });
          });
        }

        if (expectedVarCount === 0) {
          // Zero-variable template: Never push body component
        } else if (paramList.length > 0) {
          if (expectedVarCount !== null && expectedVarCount > 0) {
            while (paramList.length < expectedVarCount) {
              paramList.push({ type: "text", text: "-" });
            }
            if (paramList.length > expectedVarCount) {
              paramList.length = expectedVarCount;
            }
          }
          resolvedComponents.push({
            type: "body",
            parameters: paramList,
          });
        }
      } else {
        // If caller passed low-level components, check if header is missing and attach locked media
        const hasHeaderComp = resolvedComponents.some((c: any) => c.type?.toLowerCase() === "header");
        if (!hasHeaderComp && finalMediaUrl && (finalHeaderType === "IMAGE" || finalHeaderType === "DOCUMENT" || finalHeaderType === "VIDEO")) {
          if (finalHeaderType === "IMAGE") {
            resolvedComponents.unshift({
              type: "header",
              parameters: [{ type: "image", image: { link: finalMediaUrl } }],
            });
          } else if (finalHeaderType === "DOCUMENT") {
            resolvedComponents.unshift({
              type: "header",
              parameters: [{ type: "document", document: { link: finalMediaUrl, filename: finalFilename } }],
            });
          } else if (finalHeaderType === "VIDEO") {
            resolvedComponents.unshift({
              type: "header",
              parameters: [{ type: "video", video: { link: finalMediaUrl } }],
            });
          }
        }
      }

      // Enforce zero-variable rule: Remove any body component if expectedVarCount is 0
      const expectedVarCountGlobal = await getTemplateExpectedVarCount(
        metaSettings?.waba_id,
        accessToken,
        template_name,
        typeof body.expected_variables_count === "number" ? body.expected_variables_count : null
      );
      if (expectedVarCountGlobal === 0) {
        resolvedComponents = resolvedComponents.filter((c: any) => c.type?.toLowerCase() !== "body");
      }

      // Attach button parameters if provided (e.g. quick reply payload, dynamic url, coupon code)
      if (Array.isArray(body.buttons) && body.buttons.length > 0) {
        body.buttons.forEach((btn: any, idx: number) => {
          const subType = (btn.type || btn.sub_type || "quick_reply").toLowerCase();
          const btnIndex = String(btn.index ?? idx);
          if (subType === "quick_reply") {
            resolvedComponents.push({
              type: "button",
              sub_type: "quick_reply",
              index: btnIndex,
              parameters: [{ type: "payload", payload: btn.payload || btn.text || `BTN_${btnIndex}` }],
            });
          } else if (subType === "url") {
            resolvedComponents.push({
              type: "button",
              sub_type: "url",
              index: btnIndex,
              parameters: [{ type: "text", text: btn.text || btn.url || "" }],
            });
          } else if (subType === "copy_code") {
            resolvedComponents.push({
              type: "button",
              sub_type: "copy_code",
              index: btnIndex,
              parameters: [{ type: "coupon_code", coupon_code: btn.code || btn.coupon_code || "" }],
            });
          }
        });
      }

      const preferredLang = language_code || body.language || tplMapping?.language || (template_name === "welcome_final_u" ? "en_IN" : "en");
      const candidateLangs = isBroadcast ? [preferredLang] : [preferredLang, "en_IN", "en", "en_US"];
      const uniqueLangs = Array.from(new Set(candidateLangs));

      const now = new Date().toISOString();
      let renderedBodyText = body.rendered_body || body.message;
      if (isBroadcast) {
        const parameters = (resolvedComponents.find(component => component.type === "body")?.parameters || []) as { text?: string }[];
        if (parameters.some(parameter => !parameter.text || parameter.text === "-")) {
          return new Response(JSON.stringify({ error: "One or more mapped template variables are missing for this lead" }), {
            status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        renderedBodyText = String(approvedTemplate.components?.find((item: any) => item.type === "BODY")?.text || "")
          .replace(/\{\{(\d+)\}\}/g, (_match, slot) => parameters[Number(slot) - 1]?.text || "");
      }
      if (!renderedBodyText) {
        renderedBodyText = await resolveTemplateFullText(
          metaSettings?.waba_id,
          accessToken,
          template_name,
          rawVars || body.variables || null,
          `[Template: ${template_name}]`
        );
      }

      // 1. Upsert Contact & Conversation so that both failed and sent messages appear in chat
      const { data: contact } = await supabase
        .from("contacts")
        .upsert({ phone_number: cleanPhone, last_message_at: now }, { onConflict: "phone_number" })
        .select()
        .single();

      const { data: existingConv } = await supabase
        .from("conversations")
        .select("id")
        .eq("contact_id", contact.id)
        .maybeSingle();

      let convId = existingConv?.id;
      if (!convId) {
        const { data: newConv } = await supabase
          .from("conversations")
          .insert({ contact_id: contact.id, last_message_text: renderedBodyText, status: "open", last_message_at: now })
          .select("id")
          .single();
        convId = newConv?.id;
      }

      // 1.5 De-duplication Guard (60 seconds) for template send
      if (contact?.id && !body.force && !isBroadcast) {
        const sixtySecsAgo = new Date(Date.now() - 60 * 1000).toISOString();
        const { data: recentTemplate } = await supabase
          .from("messages")
          .select("id, created_at, status")
          .eq("contact_id", contact.id)
          .eq("direction", "outbound")
          .or(`template_name.eq.${template_name},body.ilike.%[Template: ${template_name}]%`)
          .gte("created_at", sixtySecsAgo)
          .limit(1)
          .maybeSingle();

        if (recentTemplate) {
          console.log(`[send_template] Duplicate template '${template_name}' skipped for ${cleanPhone} (already sent at ${recentTemplate.created_at})`);
          return new Response(JSON.stringify({
            success: true,
            skipped_duplicate: true,
            message: `Template '${template_name}' was already sent to ${cleanPhone} within the last 60 seconds.`,
            meta_message_id: recentTemplate.id,
          }), {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const saveBroadcastResult = async (status: "accepted" | "failed", messageId: string | null, error: string | null) => {
        if (!campaign) return;
        const { error: saveError } = await supabase.from("livmore_broadcast_sends").update({
          status, meta_message_id: messageId, error,
        }).eq("campaign", campaign).eq("contact_id", contact.id);
        if (saveError) console.error("Broadcast status could not be saved", saveError.code);
      };

      if (campaign) {
        const { error: campaignError } = await supabase.from("livmore_broadcast_campaigns")
          .upsert({ code: campaign, template_name, language_code }, { onConflict: "code", ignoreDuplicates: true });
        const { data: existingCampaign } = await supabase.from("livmore_broadcast_campaigns")
          .select("template_name, language_code").eq("code", campaign).maybeSingle();
        if (campaignError || !existingCampaign || existingCampaign.template_name !== template_name || existingCampaign.language_code !== language_code) {
          return new Response(JSON.stringify({ error: "This campaign code could not be reserved for the selected template and language" }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { error: claimError } = await supabase.from("livmore_broadcast_sends").insert({
          campaign, contact_id: contact.id, template_name, language_code,
        });
        if (claimError) {
          const { data: previous } = await supabase.from("livmore_broadcast_sends")
            .select("status, template_name, language_code").eq("campaign", campaign).eq("contact_id", contact.id).maybeSingle();
          if (previous?.status === "accepted" && previous.template_name === template_name && previous.language_code === language_code) {
            return new Response(JSON.stringify({ success: true, skipped_duplicate: true }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          return new Response(JSON.stringify({ error: previous
            ? `Campaign record already exists (${previous.status}). Confirm its outcome before retrying.`
            : "Could not reserve this campaign recipient" }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: currentContact } = await supabase.from("contacts").select("custom_variables").eq("id", contact.id).maybeSingle();
        const { data: optOut, error: optOutError } = await supabase.from("livmore_whatsapp_opt_outs")
          .select("contact_id").eq("contact_id", contact.id).maybeSingle();
        if (optOutError || optOut || currentContact?.custom_variables?.whatsapp_permission !== "opted_in") {
          await saveBroadcastResult("failed", null, "WhatsApp permission unavailable at send time");
          return new Response(JSON.stringify({ error: "WhatsApp permission unavailable at send time" }), {
            status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      let metaRes: any = null;
      let metaData: any = null;
      let matchedLang = preferredLang;
      let lastPayloadSent: Record<string, unknown> = {};

      for (const lang of uniqueLangs) {
        const payload: Record<string, unknown> = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "template",
          template: {
            name: template_name,
            language: { code: lang },
          },
        };

        if (resolvedComponents.length > 0) {
          (payload.template as Record<string, unknown>).components = resolvedComponents;
        }

        lastPayloadSent = payload;

        metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
          method: "POST",
          ...(isBroadcast ? { signal: AbortSignal.timeout(12000) } : {}),
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        metaData = await metaRes.json();

        if (metaRes.ok) {
          matchedLang = lang;
          break;
        }

        // If error is not a translation mismatch, don't keep trying languages
        if (!metaData.error?.message?.includes("translation")) {
          break;
        }
      }

      if (!metaRes || !metaRes.ok) {
        const errObj = metaData?.error;
        let fullErrMsg = errObj?.message || "Template send error";
        if (errObj?.error_data?.details) {
          fullErrMsg = `${fullErrMsg}: ${errObj.error_data.details}`;
        }
        if (errObj?.code) {
          fullErrMsg = `[Meta Error ${errObj.code}] ${fullErrMsg}`;
        }
        if (metaRes?.status < 500) await saveBroadcastResult("failed", null, fullErrMsg);

        // Persist the failed message with reason in database
        const { data: failedMsg } = await supabase
          .from("messages")
          .insert({
            conversation_id: convId,
            contact_id: contact.id,
            direction: "outbound",
            sender_type: "agent",
            message_type: "template",
            body: renderedBodyText,
            media_url: finalMediaUrl || null,
            media_type: finalHeaderType !== "NONE" ? finalHeaderType.toLowerCase() : null,
            template_name: template_name,
            template_data: { 
              template_name,
              language_code: preferredLang,
              components: resolvedComponents,
              header_type: finalHeaderType,
              header_media_url: finalMediaUrl,
              header_filename: finalFilename,
              variables: body.variables || null,
              buttons: body.buttons || null,
            },
            status: "failed",
            error_message: fullErrMsg,
            raw_payload: metaData || null,
          })
          .select()
          .maybeSingle();

        await supabase
          .from("conversations")
          .update({ 
            last_message_text: `⚠️ [Failed: ${template_name}]`, 
            last_message_at: now 
          })
          .eq("id", convId);

        return new Response(JSON.stringify({ 
          success: false, 
          error: fullErrMsg,
          message: failedMsg,
          template_name,
          header_type: finalHeaderType,
          media_url: finalMediaUrl,
          resolved_components: resolvedComponents,
          meta_payload: lastPayloadSent,
          meta_details: metaData 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const wamid = metaData.messages?.[0]?.id;
      if (campaign && !wamid) {
        return new Response(JSON.stringify({ error: "Meta returned no message ID. Verify the campaign record before retrying." }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await saveBroadcastResult("accepted", wamid || null, null);

      await supabase
        .from("conversations")
        .update({ last_message_text: renderedBodyText, last_message_at: now })
        .eq("id", convId);

      const { data: savedMsg } = await supabase
        .from("messages")
        .insert({
          conversation_id: convId,
          contact_id: contact.id,
          meta_message_id: wamid,
          direction: "outbound",
          sender_type: "agent",
          message_type: "template",
          body: renderedBodyText,
          media_url: finalMediaUrl || null,
          media_type: finalHeaderType !== "NONE" ? finalHeaderType.toLowerCase() : null,
          template_name: template_name,
          template_data: { 
            template_name,
            language_code: matchedLang,
            components: resolvedComponents,
            header_type: finalHeaderType,
            header_media_url: finalMediaUrl,
            header_filename: finalFilename,
            variables: body.variables || null,
            buttons: body.buttons || null,
          },
          status: "sent",
          error_message: null,
        })
        .select()
        .single();

      // Resolve full template text and sync to n8n_chat_histories
      const fullTemplateText = isBroadcast ? renderedBodyText : await resolveTemplateFullText(
        metaSettings?.waba_id,
        metaSettings?.access_token,
        template_name,
        rawVars || body.variables || null,
        renderedBodyText
      );
      const n8nTplContent = `Template Name - ${template_name}\nTemplate Message - ${fullTemplateText}`;
      await appendToN8nChatHistory(supabase, cleanPhone, n8nTplContent);

      return new Response(JSON.stringify({ 
        success: true, 
        message: savedMsg,
        meta: metaData, 
        template_name, 
        matched_language: matchedLang,
        header_type: finalHeaderType,
        media_url: finalMediaUrl,
        header_filename: finalFilename,
        locked_media_attached: Boolean(finalMediaUrl),
        resolved_components: resolvedComponents,
        meta_payload: lastPayloadSent,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Reusable Helper: Trigger Smart Follow-up Webhook to n8n AI Agent (for both 24h inactivity and post-call completion/failure)
    async function executeFollowupAgentWebhook(params: {
      phone_number?: string;
      lead_id?: string;
      webhook_url?: string;
      call_log_id?: string;
      trigger_condition?: string;
      trigger_description?: string;
      call_status?: string;
      call_summary?: string;
      call_duration?: number;
    }) {
      const phone_number = params.phone_number;
      const lead_id = params.lead_id;
      const call_log_id = params.call_log_id;

      const isPlaceholderUrl = (u?: string | null) =>
        !u || !u.trim() || !u.trim().startsWith("http") || u.includes("webhook.n8n.cloud/webhook/livmore-followup-ai-agent");

      // Persist webhook_url into automation_settings.followup_webhook_url if passed from UI and not placeholder
      if (!isPlaceholderUrl(params.webhook_url) && autoSettings?.id) {
        const cleanUrl = params.webhook_url!.trim();
        if (autoSettings.followup_webhook_url !== cleanUrl) {
          await supabase
            .from("automation_settings")
            .update({ followup_webhook_url: cleanUrl, updated_at: new Date().toISOString() })
            .eq("id", autoSettings.id);
          autoSettings.followup_webhook_url = cleanUrl;
        }
      }

      const targetWebhookUrl = !isPlaceholderUrl(params.webhook_url)
        ? params.webhook_url!.trim()
        : !isPlaceholderUrl(autoSettings?.followup_webhook_url)
        ? autoSettings.followup_webhook_url.trim()
        : null;

      // 1. Atomic Idempotency Guard per call_log_id BEFORE calling external webhook
      let targetCallLog: any = null;
      if (call_log_id) {
        const { data: existingLog } = await supabase
          .from("call_logs")
          .select("*")
          .eq("id", call_log_id)
          .maybeSingle();

        targetCallLog = existingLog;
        if (
          existingLog?.analysis?.followup_webhook_triggered === true ||
          existingLog?.analysis?.followup_webhook_in_flight === true
        ) {
          return {
            success: true,
            skipped_duplicate: true,
            message: "Follow-up webhook already triggered or in-flight for this call_log_id.",
          };
        }

        // Atomically claim the lock in PostgreSQL using .is("analysis->followup_webhook_triggered", null)
        // Only ONE concurrent request can ever match this WHERE clause and return a row!
        if (existingLog && targetWebhookUrl) {
          const { data: claimedRow } = await supabase
            .from("call_logs")
            .update({
              analysis: {
                ...(existingLog.analysis || {}),
                followup_webhook_triggered: true,
                followup_webhook_in_flight: true,
                followup_webhook_triggered_at: new Date().toISOString(),
              },
            })
            .eq("id", call_log_id)
            .is("analysis->followup_webhook_triggered", null)
            .select("id")
            .maybeSingle();

          if (!claimedRow) {
            return {
              success: true,
              skipped_duplicate: true,
              message: "Concurrent request already claimed follow-up webhook lock for this call_log_id.",
            };
          }
        }
      }

      // 2. Resolve Contact & Lead
      let contact: any = null;
      let lead: any = null;
      let cleanPhone = phone_number ? String(phone_number).replace(/\D/g, "") : "";
      let last10 = cleanPhone.slice(-10);

      if (lead_id) {
        const { data: lData } = await supabase
          .from("crm_leads")
          .select("*, contact:contacts(*), stage:crm_stages(*)")
          .eq("id", lead_id)
          .maybeSingle();
        lead = lData;
        if (lead?.contact) {
          contact = lead.contact;
          if (!cleanPhone && contact.phone_number) {
            cleanPhone = String(contact.phone_number).replace(/\D/g, "");
            last10 = cleanPhone.slice(-10);
          }
        }
      }

      if (!contact && cleanPhone) {
        const { data: cData } = await supabase
          .from("contacts")
          .select("*")
          .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
          .maybeSingle();
        contact = cData;
      }

      if (!lead && contact) {
        const { data: lData } = await supabase
          .from("crm_leads")
          .select("*, stage:crm_stages(*)")
          .eq("contact_id", contact.id)
          .maybeSingle();
        lead = lData;
      }

      if (!cleanPhone && targetCallLog?.to_number) {
        cleanPhone = String(targetCallLog.to_number).replace(/\D/g, "");
        last10 = cleanPhone.slice(-10);
      }

      if (!contact && !lead && !cleanPhone) {
        return { error: "Contact or Lead or phone_number not found", status: 404 };
      }
      if (contact?.custom_variables?.whatsapp_permission === "opted_out" ||
        lead?.custom_variables?.whatsapp_permission === "opted_out") {
        return { success: true, skipped: true, message: "Lead opted out of WhatsApp follow-up" };
      }

      // 3. Per-Lead & Per-Phone Cooldown Guard (120 seconds): Prevent multiple triggers for the same lead or phone within 120 seconds
      if (lead?.id || cleanPhone) {
        // Query freshest custom_variables from DB to eliminate race conditions from stale in-memory lead objects
        let currentVars = lead?.custom_variables || {};
        if (lead?.id) {
          const { data: freshLead } = await supabase
            .from("crm_leads")
            .select("custom_variables")
            .eq("id", lead.id)
            .maybeSingle();
          if (freshLead?.custom_variables) {
            currentVars = freshLead.custom_variables;
          }
        }

        const lastFwAt = currentVars?.last_followup_webhook_at;
        if (lastFwAt && Date.now() - new Date(lastFwAt).getTime() < 120 * 1000) {
          console.log(`[executeFollowupAgentWebhook] Duplicate follow-up webhook skipped for lead ${lead?.id || cleanPhone} (last triggered ${Math.round((Date.now() - new Date(lastFwAt).getTime()) / 1000)}s ago)`);
          return {
            success: true,
            skipped_duplicate: true,
            message: "Follow-up webhook was already triggered for this lead within the last 120 seconds.",
          };
        }

        if (lead?.id && targetWebhookUrl) {
          const updatedVars = {
            ...currentVars,
            last_followup_webhook_at: new Date().toISOString(),
          };
          const sixtySecsAgo = new Date(Date.now() - 60 * 1000).toISOString();
          // Atomically claim the webhook execution lock in PostgreSQL
          const { data: claimedRow } = await supabase
            .from("crm_leads")
            .update({ custom_variables: updatedVars })
            .eq("id", lead.id)
            .or(`custom_variables->>last_followup_webhook_at.is.null,custom_variables->>last_followup_webhook_at.lte.${sixtySecsAgo}`)
            .select("id")
            .maybeSingle();

          if (!claimedRow) {
            console.log(`[executeFollowupAgentWebhook] Concurrent request already claimed follow-up webhook lock for lead ${lead.id}`);
            return {
              success: true,
              skipped_duplicate: true,
              message: "Concurrent request already claimed follow-up webhook lock for this lead.",
            };
          }
          lead.custom_variables = updatedVars;
        }
      }

      // 2. Retrieve All Messages for this contact
      let messages: any[] = [];
      if (contact?.id) {
        const { data: mData } = await supabase
          .from("messages")
          .select("*")
          .eq("contact_id", contact.id)
          .order("created_at", { ascending: true })
          .limit(100);
        messages = mData || [];
      }

      const conversationHistory = messages.length > 0
        ? messages.map((m: any) => {
            let timeStr = m.created_at;
            try {
              timeStr = new Date(m.created_at).toLocaleString("en-IN", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: true,
              });
            } catch {}

            let role = "Customer";
            if (m.direction === "outbound" || m.sender_type === "agent" || m.sender_type === "system") {
              if (m.message_type === "template") {
                role = `Business (Template: ${m.template_name || "WhatsApp Template"})`;
              } else {
                role = "Business";
              }
            }

            const content = m.body || (m.media_url ? `[Attachment: ${m.media_type || "Media"}]` : "");
            return `[${timeStr}] ${role}: ${content}`;
          }).join("\n")
        : "No conversation messages recorded yet.";

      // 3. Retrieve Call Logs for this lead/contact
      let calls: any[] = [];
      let callQuery = supabase
        .from("call_logs")
        .select("id, status, duration_seconds, summary, analysis, created_at, call_started_at, call_ended_at")
        .order("created_at", { ascending: true });

      if (lead?.id && contact?.id) {
        callQuery = callQuery.or(`lead_id.eq.${lead.id},contact_id.eq.${contact.id},to_number.ilike.%${last10}%`);
      } else if (lead?.id) {
        callQuery = callQuery.eq("lead_id", lead.id);
      } else if (contact?.id) {
        callQuery = callQuery.or(`contact_id.eq.${contact.id},to_number.ilike.%${last10}%`);
      } else if (last10) {
        callQuery = callQuery.ilike("to_number", `%${last10}%`);
      }

      const { data: cLogs } = await callQuery;
      calls = cLogs || [];

      const callHistory = calls.length > 0
        ? calls.map((c: any, idx: number) => {
            let dateStr = c.call_started_at || c.created_at;
            try {
              dateStr = new Date(dateStr).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: true,
              });
            } catch {}
            const duration = c.duration_seconds != null ? `${c.duration_seconds}s` : "0s";
            const status = c.status || "completed";
            const failureReason = c.analysis?.error || c.analysis?.failure_reason || c.analysis?.error_details || c.analysis?.call_error;
            let summaryText = c.summary?.trim();
            if (!summaryText) {
              if (status === "failed") {
                summaryText = failureReason ? `Call failed: ${failureReason}` : "Call failed or was not answered by customer.";
              } else {
                summaryText = "Call completed with no summary available.";
              }
            } else if (status === "failed" && failureReason && !summaryText.includes(String(failureReason))) {
              summaryText = `${summaryText} (Diagnostic: ${failureReason})`;
            }
            return `Call ${idx + 1} (${dateStr}): Status: ${status} | Duration: ${duration}\nSummary: ${summaryText}`;
          }).join("\n\n")
        : "No call history recorded yet.";

      // 4. Retrieve & Format Previous Follow-up Information
      let previousFollowupsStr = "No previous follow-up recorded yet.";
      const rawFollowups: any[] = [];

      if (Array.isArray(lead?.custom_variables?.followup_history) && lead.custom_variables.followup_history.length > 0) {
        rawFollowups.push(...lead.custom_variables.followup_history);
      } else if (lead?.id) {
        const { data: fNotes } = await supabase
          .from("crm_notes")
          .select("*")
          .eq("lead_id", lead.id)
          .ilike("content", "%[Follow-up Action%")
          .order("created_at", { ascending: true });

        if (fNotes && fNotes.length > 0) {
          fNotes.forEach((n: any) => {
            const content = n.content || "";
            const actionMatch = content.match(/\[Follow-up Action:\s*([^\]]+)\]/i);
            const templateMatch = content.match(/Template:\s*([^\n\r|]+)/i);
            const callTimeMatch = content.match(/(?:Call at|Scheduled Call at)\s*([^\n\r|]+)/i);
            const agendaMatch = content.match(/Agenda:\s*([^\n\r]+)/i);
            const reasonMatch = content.match(/Reason:\s*([^\n\r]+)/i);
            const noteMatch = content.match(/Internal Note:\s*([^\n\r]+)/i);
            const stageMatch = content.match(/(?:Lead Stage|Stage):\s*([^\n\r]+)/i);

            rawFollowups.push({
              timestamp: n.created_at,
              follow_up_type: actionMatch ? actionMatch[1].trim().toLowerCase() : "template",
              template_name: templateMatch ? templateMatch[1].trim() : null,
              call_time: callTimeMatch ? callTimeMatch[1].trim() : null,
              call_agenda: agendaMatch ? agendaMatch[1].trim() : null,
              reason: reasonMatch ? reasonMatch[1].trim() : null,
              internal_note: noteMatch ? noteMatch[1].trim() : null,
              lead_stage: stageMatch ? stageMatch[1].trim() : null,
            });
          });
        }
      }

      if (rawFollowups.length > 0) {
        previousFollowupsStr = rawFollowups.map((f: any, idx: number) => {
          let dateStr = f.timestamp || new Date().toISOString();
          try {
            dateStr = new Date(dateStr).toLocaleString("en-IN", {
              month: "short",
              day: "numeric",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            });
          } catch {}

          const fType = f.follow_up_type || f.action || "template";
          const tName = f.template_name ? f.template_name : "N/A";
          const cTime = f.call_time ? f.call_time : "N/A";
          const cAgenda = f.call_agenda ? f.call_agenda : "N/A";
          const rReason = f.reason ? f.reason : "N/A";
          const iNote = f.internal_note ? f.internal_note : "N/A";
          const lStage = f.lead_stage ? `\n• Lead Stage: ${f.lead_stage}` : "";

          return `Follow-up ${idx + 1} (${dateStr}):\n• Follow-up Type: ${fType}\n• Template Message: ${tName}\n• Call Time: ${cTime}\n• Call Agenda: ${cAgenda}\n• Reason: ${rReason}\n• Internal Note: ${iNote}${lStage}`;
        }).join("\n\n");
      }

      // 5. Construct Outbound Webhook Payload
      const leadStage = lead?.stage?.name || "Lead";
      const customVars = lead?.custom_variables || {};
      const leadSource = lead?.source || customVars.source || customVars.lead_source || "WhatsApp Inbound";
      const contactName = contact?.name || lead?.title || "Customer";
      const budget = lead?.budget || customVars.budget || null;
      const configuration = lead?.configuration || customVars.configuration || null;
      const preferredLocation = lead?.preferred_location || customVars.preferred_location || null;
      const preferredCallTime = lead?.preferred_call_time || customVars.call_preferred_time || customVars.preferred_call_time || null;
      const siteVisitTime = customVars.site_visit_time || customVars.site_visit_datetime || null;
      const latestCall = calls.length > 0 ? calls[calls.length - 1] : null;
      const latestCallFailure = latestCall?.analysis?.error || latestCall?.analysis?.failure_reason;
      const resolvedCallStatus = params.call_status || latestCall?.status || lead?.call_status || null;
      let resolvedCallSummary = params.call_summary || latestCall?.summary || null;
      if (resolvedCallStatus === "failed" && !resolvedCallSummary && latestCallFailure) {
        resolvedCallSummary = `Call failed: ${latestCallFailure}`;
      }
      const condition = params.trigger_condition || "24h_inactivity";

      const followupPayload = {
        event: condition === "after_call_finished" ? "after_call_followup_trigger" : "followup_trigger_due",
        timestamp: new Date().toISOString(),
        phone_number: contact?.phone_number || cleanPhone,
        lead_stage: leadStage,
        source: leadSource,
        contact_name: contactName,
        budget: budget,
        configuration: configuration,
        preferred_location: preferredLocation,
        preferred_call_time: preferredCallTime,
        site_visit_time: siteVisitTime,
        call_status: resolvedCallStatus,
        call_summary: resolvedCallSummary,
        conversation_history: conversationHistory,
        call_history: callHistory,
        previous_followups: previousFollowupsStr,
        previous_followup_history: rawFollowups,
        trigger: {
          condition: condition,
          description: params.trigger_description || (
            condition === "after_call_finished"
              ? `Follow-up triggered automatically after voice call finished (status: ${resolvedCallStatus || "completed"})`
              : "Follow-up triggered: 24 hours of inactivity across all communication"
          ),
          call_log_id: call_log_id || latestCall?.id || null,
          call_status: resolvedCallStatus,
          call_duration: params.call_duration ?? latestCall?.duration_seconds ?? null,
        },
        contact: {
          name: contactName,
          phone_number: contact?.phone_number || cleanPhone,
        },
        lead: {
          stage: leadStage,
          source: leadSource,
          budget: budget,
          configuration: configuration,
          preferred_call_time: preferredCallTime,
          call_status: resolvedCallStatus,
          custom_variables: customVars,
        },
        custom_variables: customVars,
      };

      // 6. Dispatch Webhook if URL is configured
      let webhookDispatched = false;
      let webhookStatus = 0;
      let webhookError: string | null = null;

      if (targetWebhookUrl) {
        try {
          const wRes = await fetch(targetWebhookUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "Livmore-Followup-Engine/2.0",
            },
            body: JSON.stringify(followupPayload),
          });
          webhookStatus = wRes.status;
          if (wRes.ok) {
            webhookDispatched = true;
          } else {
            const errTxt = await wRes.text().catch(() => "");
            webhookError = `Webhook returned HTTP ${wRes.status}: ${errTxt.slice(0, 200)}`;
          }
        } catch (wErr: any) {
          webhookError = wErr.message || "Network error dispatching webhook";
        }
      } else {
        webhookError = "Follow-up Webhook URL is not configured in Follow-ups -> Setup";
      }

      if (call_log_id && targetCallLog) {
        const { data: latestLogRow } = await supabase
          .from("call_logs")
          .select("analysis")
          .eq("id", call_log_id)
          .maybeSingle();

        await supabase
          .from("call_logs")
          .update({
            analysis: {
              ...(latestLogRow?.analysis || targetCallLog.analysis || {}),
              followup_webhook_triggered: webhookDispatched,
              followup_webhook_triggered_at: webhookDispatched ? new Date().toISOString() : null,
              followup_webhook_status: webhookStatus,
              followup_webhook_error: webhookError,
              followup_webhook_url_used: targetWebhookUrl,
            },
          })
          .eq("id", call_log_id);
      }

      return {
        success: true,
        webhook_dispatched: webhookDispatched,
        webhook_status: webhookStatus,
        webhook_error: webhookError,
        webhook_url_used: targetWebhookUrl || null,
        payload: followupPayload,
      };
    }

    // Reusable Helper: Dispatch Due 24h Inactivity Follow-ups Automatically
    async function dispatchDueFollowups(params: {
      webhook_url?: string;
      force?: boolean;
    }) {
      const isPlaceholderUrl = (u?: string | null) =>
        !u || !u.trim() || !u.trim().startsWith("http") || u.includes("webhook.n8n.cloud/webhook/livmore-followup-ai-agent");

      // Persist webhook_url into automation_settings.followup_webhook_url if passed and not placeholder
      if (!isPlaceholderUrl(params.webhook_url) && autoSettings?.id) {
        const cleanUrl = params.webhook_url!.trim();
        if (autoSettings.followup_webhook_url !== cleanUrl) {
          await supabase
            .from("automation_settings")
            .update({ followup_webhook_url: cleanUrl, updated_at: new Date().toISOString() })
            .eq("id", autoSettings.id);
          autoSettings.followup_webhook_url = cleanUrl;
        }
      }

      const targetWebhookUrl = !isPlaceholderUrl(params.webhook_url)
        ? params.webhook_url!.trim()
        : !isPlaceholderUrl(autoSettings?.followup_webhook_url)
        ? autoSettings.followup_webhook_url.trim()
        : null;

      const isEnabled = autoSettings?.is_followup_enabled ?? true;
      if (!isEnabled && !params.force) {
        return {
          success: false,
          message: "Automated follow-up is disabled in automation settings.",
          dispatched_count: 0,
          dispatched: [],
          skipped: [],
        };
      }

      const inactivityHours = Number(autoSettings?.followup_inactivity_hours) || 24;
      const inactivityMs = inactivityHours * 60 * 60 * 1000;
      const now = Date.now();

      // Fetch active leads
      const { data: leads, error: leadsErr } = await supabase
        .from("crm_leads")
        .select(`
          id,
          title,
          budget,
          configuration,
          preferred_location,
          preferred_call_time,
          call_status,
          custom_variables,
          created_at,
          contact_id,
          stage_id,
          contact:contacts(id, name, phone_number, last_message_at),
          stage:crm_stages(id, name, slug)
        `)
        .order("created_at", { ascending: false });

      if (leadsErr || !leads) {
        return {
          success: false,
          error: leadsErr?.message || "Failed to load leads for follow-up dispatch",
          dispatched_count: 0,
          dispatched: [],
        };
      }

      const dispatched: any[] = [];
      const skipped: any[] = [];

      // High-Impact Performance Optimization:
      // Batch fetch recent call logs across the platform ONCE, eliminating N individual SQL queries per lead!
      const { data: recentCallLogs } = await supabase
        .from("call_logs")
        .select("id, lead_id, contact_id, to_number, created_at, call_started_at, call_ended_at, status")
        .order("created_at", { ascending: false })
        .limit(100);

      const cachedCalls = recentCallLogs || [];

      type FollowupLead = Omit<(typeof leads)[number], "contact" | "stage"> & {
        contact: { id: string; name: string | null; phone_number: string; last_message_at: string | null } | null;
        stage: { id: string; name: string; slug: string } | null;
      };
      for (const lead of leads as unknown as FollowupLead[]) {
        const stageSlug = (lead.stage?.slug || "").toLowerCase();
        const stageName = (lead.stage?.name || "").toLowerCase();

        // 1. Skip terminal/dormant/lost/converted stages
        if (
          stageSlug === "dormant" ||
          stageSlug === "lost" ||
          stageSlug === "closed-won" ||
          stageSlug === "converted" ||
          stageName.includes("dormant") ||
          stageName.includes("lost") ||
          stageName.includes("converted")
        ) {
          continue;
        }

        const customVars = lead.custom_variables || {};

        // 2. Opt-out check: Skip if user turned off 24h follow-up for this lead/number
        if (
          customVars.disable_followup === true ||
          customVars.disable_inactivity_followup === true
        ) {
          skipped.push({
            lead_id: lead.id,
            phone: lead.contact?.phone_number,
            reason: "Follow-up disabled for this lead/number",
          });
          continue;
        }

        // 3. Skip if there is an active future scheduled call
        const futureCallTime = lead.preferred_call_time || customVars.call_preferred_time || customVars.preferred_call_time;
        if (futureCallTime) {
          const fTime = new Date(futureCallTime).getTime();
          if (!isNaN(fTime) && fTime > now) {
            skipped.push({
              lead_id: lead.id,
              phone: lead.contact?.phone_number,
              reason: `Active future scheduled call at ${futureCallTime}`,
            });
            continue;
          }
        }

        // 4. Calculate latest activity timestamp across all communications:
        // a) Lead created_at
        let latestMs = lead.created_at ? new Date(lead.created_at).getTime() : 0;
        let latestSource = "lead_created";

        // b) Contact last_message_at (already joined from contacts table - zero extra SQL queries!)
        if (lead.contact?.last_message_at) {
          const msgMs = new Date(lead.contact.last_message_at).getTime();
          if (!isNaN(msgMs) && msgMs > latestMs) {
            latestMs = msgMs;
            latestSource = "whatsapp_message";
          }
        }

        // c) In-memory lookup in cachedCalls (eliminates individual call_logs queries per lead!)
        const cleanPhone = lead.contact?.phone_number ? String(lead.contact.phone_number).replace(/\D/g, "") : "";
        const last10 = cleanPhone.slice(-10);
        const matchedCall = cachedCalls.find((c: any) =>
          (lead.id && c.lead_id === lead.id) ||
          (lead.contact?.id && c.contact_id === lead.contact.id) ||
          (last10 && c.to_number && String(c.to_number).replace(/\D/g, "").endsWith(last10))
        );

        if (matchedCall) {
          const callTime = matchedCall.call_ended_at || matchedCall.call_started_at || matchedCall.created_at;
          if (callTime) {
            const cMs = new Date(callTime).getTime();
            if (!isNaN(cMs) && cMs > latestMs) {
              latestMs = cMs;
              latestSource = `call (${matchedCall.status || "ended"})`;
            }
          }
        }

        // d) Check previous follow-up actions recorded in lead.custom_variables.followup_history
        if (Array.isArray(customVars.followup_history) && customVars.followup_history.length > 0) {
          for (const f of customVars.followup_history) {
            if (f.timestamp) {
              const fMs = new Date(f.timestamp).getTime();
              if (!isNaN(fMs) && fMs > latestMs) {
                latestMs = fMs;
                latestSource = `followup_action (${f.follow_up_type || "action"})`;
              }
            }
          }
        }

        if (latestMs === 0) continue;

        const elapsedMs = now - latestMs;
        const hoursInactive = Math.floor(elapsedMs / (3600 * 1000));
        const latestIso = new Date(latestMs).toISOString();

        if (elapsedMs < inactivityMs) {
          skipped.push({
            lead_id: lead.id,
            phone: lead.contact?.phone_number,
            hours_inactive: hoursInactive,
            latest_source: latestSource,
            latest_activity: latestIso,
            reason: `Only ${hoursInactive}h inactive (< ${inactivityHours}h threshold) [latest: ${latestSource} at ${latestIso}]`,
          });
          continue;
        }

        // 5. Strict Idempotency Check:
        // Do not trigger repeatedly for the same inactivity window!
        const lastAnchor = customVars.last_inactivity_followup_anchor;
        const lastDispatchedAt = customVars.last_inactivity_followup_at;

        if (lastAnchor === latestIso) {
          skipped.push({
            lead_id: lead.id,
            phone: lead.contact?.phone_number,
            hours_inactive: hoursInactive,
            reason: `Already dispatched for inactivity anchor ${latestIso}`,
          });
          continue;
        }

        if (lastDispatchedAt) {
          const dispatchedMs = new Date(lastDispatchedAt).getTime();
          if (dispatchedMs >= latestMs) {
            skipped.push({
              lead_id: lead.id,
              phone: lead.contact?.phone_number,
              hours_inactive: hoursInactive,
              reason: `Already dispatched at ${lastDispatchedAt} after latest activity (${latestIso})`,
            });
            continue;
          }
        }

        // 6. Lead is due for 24h inactivity follow-up!
        const updatedCustomVars = {
          ...customVars,
          last_inactivity_followup_anchor: latestIso,
          last_inactivity_followup_at: new Date().toISOString(),
          last_inactivity_hours_inactive: hoursInactive,
        };

        // Atomically claim the inactivity window in PostgreSQL to prevent concurrent runs from multiple workers/tabs
        const { data: claimedLead } = await supabase
          .from("crm_leads")
          .update({
            custom_variables: updatedCustomVars,
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id)
          .or(`custom_variables->>last_inactivity_followup_anchor.is.null,custom_variables->>last_inactivity_followup_anchor.neq.${latestIso}`)
          .select("id")
          .maybeSingle();

        if (!claimedLead) {
          skipped.push({
            lead_id: lead.id,
            phone: lead.contact?.phone_number,
            hours_inactive: hoursInactive,
            reason: `Concurrent worker already claimed inactivity anchor ${latestIso}`,
          });
          continue;
        }

        // Record internal CRM note for visibility (Only after successfully claiming atomic lock!)
        await supabase.from("crm_notes").insert({
          lead_id: lead.id,
          author_name: "Follow-up Automation Engine",
          content: `[24h Inactivity Follow-up Dispatched]\nInactivity reached ${hoursInactive}h (latest activity: ${latestSource} at ${latestIso}). Dispatched to Follow-up AI Agent.`,
        });

        // 7. Dispatch Follow-up Webhook to n8n AI Agent
        const webhookRes = await executeFollowupAgentWebhook({
          phone_number: lead.contact?.phone_number || cleanPhone,
          lead_id: lead.id,
          webhook_url: targetWebhookUrl || undefined,
          trigger_condition: "24h_inactivity",
          trigger_description: `Follow-up triggered automatically: ${hoursInactive} hours of inactivity across all communication (latest: ${latestSource})`,
        });

        dispatched.push({
          lead_id: lead.id,
          phone: lead.contact?.phone_number || cleanPhone,
          contact_name: lead.contact?.name,
          hours_inactive: hoursInactive,
          latest_activity: latestIso,
          latest_source: latestSource,
          webhook_status: webhookRes.webhook_status,
          webhook_dispatched: webhookRes.webhook_dispatched,
          webhook_error: webhookRes.webhook_error,
        });
      }

      return {
        success: true,
        dispatched_count: dispatched.length,
        dispatched,
        skipped,
      };
    }

    // Action 4B: Trigger Smart Follow-up Webhook to n8n AI Agent
    if (action === "trigger_followup_webhook" || action === "dispatch_followup") {
      const phone_number = body.phone_number || body.phone || body.mobile || body.mobile_number || headerPhone;
      const lead_id = body.lead_id || headerLeadId;

      if (!phone_number && !lead_id) {
        return new Response(JSON.stringify({ error: "Missing phone_number or lead_id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const result = await executeFollowupAgentWebhook({
        phone_number,
        lead_id,
        webhook_url: body.webhook_url,
        call_log_id: body.call_log_id,
        trigger_condition: body.trigger_condition || "24h_inactivity",
        trigger_description: body.trigger_description,
        call_status: body.call_status,
        call_summary: body.call_summary,
        call_duration: body.call_duration,
      });

      if (result.error) {
        return new Response(JSON.stringify({ error: result.error }), {
          status: result.status || 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 4B-2: Dispatch Due 24h Inactivity Follow-ups Automatically (Can be triggered by cron / n8n / dashboard)
    if (action === "dispatch_due_followups" || action === "dispatch_inactivity_followups") {
      const force = body.force ?? false;
      const result = await dispatchDueFollowups({
        webhook_url: body.followup_webhook_url || body.webhook_url,
        force,
      });
      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 4B-3: Toggle 24h Auto Follow-up for a Specific Lead / Phone Number
    if (action === "toggle_lead_followup" || action === "set_followup_status") {
      const lead_id = body.lead_id;
      const phone_number = body.phone_number || body.phone || body.mobile || headerPhone;
      const disable_followup = body.disable_followup ?? body.disabled ?? false;

      let targetLead: any = null;
      if (lead_id) {
        const { data } = await supabase.from("crm_leads").select("*").eq("id", lead_id).maybeSingle();
        targetLead = data;
      }
      if (!targetLead && phone_number) {
        const cleanPhone = parseAndSanitizePhoneNumber(phone_number).primaryPhone;
        const last10 = cleanPhone.slice(-10);
        const { data: c } = await supabase.from("contacts").select("id").or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`).maybeSingle();
        if (c?.id) {
          const { data: l } = await supabase.from("crm_leads").select("*").eq("contact_id", c.id).maybeSingle();
          targetLead = l;
        }
      }

      if (targetLead) {
        const updatedVars = {
          ...(targetLead.custom_variables || {}),
          disable_followup: Boolean(disable_followup),
        };
        await supabase.from("crm_leads").update({
          custom_variables: updatedVars,
          updated_at: new Date().toISOString(),
        }).eq("id", targetLead.id);

        return new Response(JSON.stringify({
          success: true,
          lead_id: targetLead.id,
          disable_followup: Boolean(disable_followup),
          message: `24h Automated Follow-up ${disable_followup ? "disabled" : "enabled"} for this lead.`,
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ error: "Lead or contact not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 4C: Process Inbound Follow-up Agent Action (template / call / none)
    if (
      action === "process_followup_action" ||
      action === "handle_followup_action" ||
      action === "execute_followup_action" ||
      Boolean(body.follow_up_type) ||
      Boolean(body.followup_type)
    ) {
      const phone_number = body.phone_number || body.phone || body.mobile || body.mobile_number || body.to || headerPhone;
      const rawType = String(body.follow_up_type || body.followup_type || body.type || body.action_type || "template").toLowerCase();
      let follow_up_type: "template" | "call" | "none" = "template";
      if (rawType.includes("call") || rawType.includes("phone")) {
        follow_up_type = "call";
      } else if (rawType.includes("none") || rawType.includes("dormant") || rawType.includes("stop") || rawType.includes("close")) {
        follow_up_type = "none";
      } else {
        follow_up_type = "template";
      }

      const template_name = body.template_name || body.template || body.templateName;
      const call_time = body.call_time || 
                        body.call_datetime || 
                        body.scheduled_time || 
                        body.preferred_call_time || 
                        body.preffered_call_time || 
                        body.call_preferred_time || 
                        body.next_call_time || 
                        body.time;
      const site_visit_time = body.site_visit_time || body.site_visit_datetime || body.site_visit || body.siteVisitTime;
      const call_agenda = body.call_agenda || body.agenda || body.call_reason || body.topic || "";
      const reason = body.reason || body.follow_up_reason || body.notes || "";
      const internal_note = body.internal_note || body.note || body.agent_note || "";
      const incomingStage = body.lead_stage || body.stage || body.stage_name || body.stage_slug || body.leadStage;

      if (!phone_number) {
        return new Response(JSON.stringify({ error: "Missing phone_number. Phone number is required as the unique identifier per lead." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const parsedPhone = parseAndSanitizePhoneNumber(phone_number);
      const cleanPhone = parsedPhone.primaryPhone;
      const last10 = cleanPhone.slice(-10);

      // 1. Resolve Contact
      let contact: any = null;
      if (cleanPhone) {
        const { data: cData } = await supabase
          .from("contacts")
          .select("*")
          .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
          .maybeSingle();
        contact = cData;
      }

      // 2. Resolve Lead
      let lead: any = null;
      if (contact) {
        const { data: lData } = await supabase
          .from("crm_leads")
          .select("*, stage:crm_stages(*)")
          .eq("contact_id", contact.id)
          .maybeSingle();
        lead = lData;
      } else if (body.lead_id) {
        const { data: lData } = await supabase
          .from("crm_leads")
          .select("*, contact:contacts(*), stage:crm_stages(*)")
          .eq("id", body.lead_id)
          .maybeSingle();
        lead = lData;
        if (!contact && lead?.contact) contact = lead.contact;
      }

      if (!contact && cleanPhone) {
        const { data: newC } = await supabase
          .from("contacts")
          .insert({ phone_number: cleanPhone, last_message_at: new Date().toISOString() })
          .select()
          .single();
        contact = newC;
      }

      if (contact && !lead) {
        const { data: defaultStage } = await supabase
          .from("crm_stages")
          .select("id")
          .order("position", { ascending: true })
          .limit(1)
          .maybeSingle();

        const { data: newLead } = await supabase
          .from("crm_leads")
          .insert({
            contact_id: contact.id,
            stage_id: defaultStage?.id || null,
            title: `Lead - ${cleanPhone}`,
            priority: "medium",
            custom_variables: {},
          })
          .select("*, stage:crm_stages(*)")
          .single();
        lead = newLead;
      }

      const executionResult: Record<string, any> = { follow_up_type };
      if (follow_up_type !== "none" && (contact?.custom_variables?.whatsapp_permission === "opted_out" ||
        lead?.custom_variables?.whatsapp_permission === "opted_out")) {
        return new Response(JSON.stringify({ success: true, skipped: true, message: "Lead opted out of follow-up" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // EXECUTE ACTION 1: TEMPLATE
      if (follow_up_type === "template") {
        if (!template_name) {
          return new Response(JSON.stringify({ error: "template_name is required when follow_up_type is 'template'" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        // De-duplication Guard (3 minutes): Prevent sending the exact same template to the same contact multiple times
        if (contact?.id && !body.force) {
          const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();
          const { data: recentTemplate } = await supabase
            .from("messages")
            .select("id, created_at, status")
            .eq("contact_id", contact.id)
            .eq("direction", "outbound")
            .or(`template_name.eq.${template_name},body.ilike.%[Template: ${template_name}]%`)
            .gte("created_at", threeMinutesAgo)
            .limit(1)
            .maybeSingle();

          if (recentTemplate) {
            console.log(`[process_followup_action] Duplicate template '${template_name}' skipped for ${cleanPhone} (already sent at ${recentTemplate.created_at})`);
            return new Response(JSON.stringify({
              success: true,
              skipped_duplicate: true,
              message: `Duplicate follow-up action skipped: Template '${template_name}' was already delivered to ${cleanPhone} within the last 3 minutes.`,
              follow_up_type: "template",
              template_name,
            }), {
              status: 200,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }

        const { data: metaSettings } = await supabase.from("meta_settings").select("*").limit(1).maybeSingle();
        const phoneNumberId = metaSettings?.phone_number_id;
        const accessToken = metaSettings?.access_token;

        if (phoneNumberId && accessToken && contact?.phone_number) {
          try {
            // 1. Fetch template mapping from database
            const { data: tplMapping } = await supabase
              .from("template_mappings")
              .select("*")
              .eq("template_name", template_name)
              .maybeSingle();

            // 2. Resolve Lead name details
            const rawName = contact?.name || lead?.title || "";
            const nameParts = rawName.trim().split(/\s+/);
            const firstName = nameParts[0] || "Customer";
            const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";
            const fullName = rawName || "Customer";

            // 3. Resolve Header Components (Image, Video, Document)
            const finalHeaderType = (body.header_type || tplMapping?.header_type || "NONE").toUpperCase();
            const rawMediaUrl = body.header_media_url || body.media_url || tplMapping?.header_media_url || null;
            const finalMediaUrl = (typeof rawMediaUrl === "string" && (rawMediaUrl.startsWith("http://") || rawMediaUrl.startsWith("https://"))) ? rawMediaUrl.trim() : null;
            const finalFilename = body.header_filename || body.filename || tplMapping?.header_filename || "Document.pdf";

            const components: Array<Record<string, unknown>> = [];

            if (finalMediaUrl && (finalHeaderType === "IMAGE" || finalHeaderType === "DOCUMENT" || finalHeaderType === "VIDEO")) {
              if (finalHeaderType === "IMAGE") {
                components.push({ type: "header", parameters: [{ type: "image", image: { link: finalMediaUrl } }] });
              } else if (finalHeaderType === "DOCUMENT") {
                components.push({ type: "header", parameters: [{ type: "document", document: { link: finalMediaUrl, filename: finalFilename } }] });
              } else if (finalHeaderType === "VIDEO") {
                components.push({ type: "header", parameters: [{ type: "video", video: { link: finalMediaUrl } }] });
              }
            }

            // 4. Resolve Body Parameters
            let rawVars = body.variables || body.params || body.parameters || null;

            const expectedVarCount = await getTemplateExpectedVarCount(
              metaSettings?.waba_id,
              accessToken,
              template_name,
              typeof body.expected_variables_count === "number" ? body.expected_variables_count : null
            );

            const isBlankVal = (val: unknown): boolean => {
              if (val === null || val === undefined) return true;
              const str = String(val).trim();
              if (!str) return true;
              return ["n/a", "none", "null", "undefined", "not specified", "-", "nil"].includes(str.toLowerCase());
            };

            if (expectedVarCount === 0) {
              rawVars = {};
            } else if (!rawVars || (typeof rawVars === "object" && Object.keys(rawVars).length === 0)) {
              const autoResolved: Record<string, string> = {};
              if (tplMapping?.variable_mappings && Object.keys(tplMapping.variable_mappings).length > 0) {
                const mappingObj = tplMapping.variable_mappings;
                const fallbackObj = tplMapping.fallback_values || {};
                const keys = Object.keys(mappingObj).sort((a: string, b: string) => parseInt(a, 10) - parseInt(b, 10));

                for (const k of keys) {
                  const mappedField = mappingObj[k];
                  const fb = (fallbackObj[k] || "").trim();

                  let rawVal: string | null = null;
                  if (mappedField?.startsWith("static:")) {
                    rawVal = mappedField.slice(7);
                  } else if (mappedField === "first_name") {
                    rawVal = firstName;
                  } else if (mappedField === "full_name") {
                    rawVal = fullName;
                  } else if (mappedField === "last_name") {
                    rawVal = lastName;
                  } else if (mappedField === "phone_number") {
                    rawVal = String(contact.phone_number);
                  } else if (mappedField === "budget") {
                    rawVal = lead?.budget || lead?.custom_variables?.budget || null;
                  } else if (mappedField === "configuration") {
                    rawVal = lead?.configuration || lead?.custom_variables?.configuration || null;
                  } else if (mappedField === "preferred_location") {
                    rawVal = lead?.preferred_location || lead?.custom_variables?.preferred_location || null;
                  } else if (mappedField === "preferred_call_time") {
                    rawVal = lead?.preferred_call_time || lead?.custom_variables?.preferred_call_time || null;
                  } else if (mappedField === "site_visit_time") {
                    rawVal = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
                  } else if (mappedField === "site_visit_date" || mappedField === "visit_date") {
                    const direct = lead?.custom_variables?.site_visit_date || lead?.custom_variables?.visit_date;
                    if (direct && !isBlankVal(direct)) {
                      rawVal = direct;
                    } else {
                      const rawSv = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
                      const parsed = parseSiteVisitDateTime(rawSv);
                      if (parsed) rawVal = parsed.date;
                    }
                  } else if (mappedField === "site_visit_time_12h" || mappedField === "site_visit_slot" || mappedField === "site_visit_time_formatted" || mappedField === "visit_time") {
                    const direct = lead?.custom_variables?.site_visit_time_12h || lead?.custom_variables?.site_visit_slot || lead?.custom_variables?.visit_time;
                    if (direct && !isBlankVal(direct)) {
                      rawVal = direct;
                    } else {
                      const rawSv = lead?.custom_variables?.site_visit_time || lead?.custom_variables?.site_visit_datetime || null;
                      const parsed = parseSiteVisitDateTime(rawSv);
                      if (parsed) rawVal = parsed.time;
                    }
                  } else if (mappedField === "brochure") {
                    rawVal = lead?.custom_variables?.brochure || null;
                  } else if (mappedField === "stage") {
                    rawVal = lead?.stage?.name || lead?.custom_variables?.stage || null;
                  } else if (mappedField && lead?.custom_variables?.[mappedField]) {
                    rawVal = String(lead.custom_variables[mappedField]);
                  } else if (mappedField && lead?.[mappedField]) {
                    rawVal = String(lead[mappedField]);
                  }

                  if (!isBlankVal(rawVal)) {
                    autoResolved[k] = String(rawVal).trim();
                  } else if (fb) {
                    autoResolved[k] = fb;
                  } else if (k === "1") {
                    autoResolved[k] = firstName || "Customer";
                  } else {
                    autoResolved[k] = "-";
                  }
                }
              } else {
                autoResolved["1"] = firstName || "Customer";
              }
              rawVars = autoResolved;
            }

            const paramList: Array<{ type: string; text: string }> = [];

            if (Array.isArray(rawVars)) {
              rawVars.forEach((val, idx) => {
                let textVal = String(val ?? "").trim();
                const slotKey = String(idx + 1);
                if (!textVal || isBlankVal(textVal)) {
                  const fb = tplMapping?.fallback_values?.[slotKey];
                  if (fb && String(fb).trim()) {
                    textVal = String(fb).trim();
                  } else if (slotKey === "1") {
                    textVal = "Customer";
                  } else {
                    textVal = "-";
                  }
                }
                paramList.push({ type: "text", text: textVal });
              });
            } else if (typeof rawVars === "object" && rawVars !== null) {
              const keys = Object.keys(rawVars).sort((a: string, b: string) => parseInt(a, 10) - parseInt(b, 10));
              keys.forEach((k) => {
                let textVal = String(rawVars[k] ?? "").trim();
                if (!textVal || isBlankVal(textVal)) {
                  const fb = tplMapping?.fallback_values?.[k];
                  if (fb && String(fb).trim()) {
                    textVal = String(fb).trim();
                  } else if (k === "1") {
                    textVal = "Customer";
                  } else {
                    textVal = "-";
                  }
                }
                paramList.push({ type: "text", text: textVal });
              });
            }

            if (expectedVarCount === 0) {
              // Zero-variable template: Never push body component
            } else if (paramList.length > 0) {
              if (expectedVarCount !== null && expectedVarCount > 0) {
                while (paramList.length < expectedVarCount) {
                  paramList.push({ type: "text", text: "-" });
                }
                if (paramList.length > expectedVarCount) {
                  paramList.length = expectedVarCount;
                }
              }
              components.push({
                type: "body",
                parameters: paramList,
              });
            }

            const preferredLang = body.language_code || tplMapping?.language || (template_name === "welcome_final_u" ? "en_IN" : "en");
            const candidateLangs = [preferredLang, "en_IN", "en", "en_US"];
            const uniqueLangs = Array.from(new Set(candidateLangs));

            let metaRes: any = null;
            let metaData: any = null;

            for (const lang of uniqueLangs) {
              const tPayload: Record<string, any> = {
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: String(contact.phone_number).replace(/\D/g, ""),
                type: "template",
                template: {
                  name: template_name,
                  language: { code: lang },
                },
              };

              if (components.length > 0) {
                tPayload.template.components = components;
              }

              metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(tPayload),
              });
              metaData = await metaRes.json();

              if (metaRes.ok) {
                executionResult.matched_language = lang;
                break;
              }

              // If error is not a translation mismatch, don't keep trying languages
              if (!metaData.error?.message?.includes("translation")) {
                break;
              }
            }

            executionResult.meta_response = metaData;
            executionResult.components = components;

            const metaMsgId = metaData?.messages?.[0]?.id || null;
            const isSuccess = metaRes?.ok && Boolean(metaMsgId);
            const metaErrMsg = isSuccess ? null : (metaData?.error?.message || "Failed to dispatch template via Meta Cloud API");

            if (!isSuccess) {
              console.error("Meta Template Send Error:", metaData);
              executionResult.meta_error = metaErrMsg;
            }

            // Update contact last_message_at -> Resets the rolling 24-hr inactivity clock!
            await supabase
              .from("contacts")
              .update({ last_message_at: new Date().toISOString() })
              .eq("id", contact.id);

            // Record message in conversations & messages table
            let convId = null;
            const { data: existingConv } = await supabase
              .from("conversations")
              .select("id")
              .eq("contact_id", contact.id)
              .maybeSingle();

            let fullTemplateText = `[Template: ${template_name}]`;
            if (isSuccess) {
              fullTemplateText = await resolveTemplateFullText(
                metaSettings?.waba_id,
                accessToken,
                template_name,
                rawVars || null,
                `[Template: ${template_name}]`
              );
            }
            const cleanFinalText = isSuccess ? fullTemplateText : `⚠️ [Failed: ${template_name}]`;

            const nowIso = new Date().toISOString();
            if (existingConv) {
              convId = existingConv.id;
              await supabase
                .from("conversations")
                .update({
                  last_message_text: cleanFinalText,
                  last_message_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("id", convId);
            } else {
              const { data: newConv } = await supabase
                .from("conversations")
                .insert({
                  contact_id: contact.id,
                  last_message_text: cleanFinalText,
                  last_message_at: nowIso,
                  status: "open",
                })
                .select("id")
                .single();
              convId = newConv?.id;
            }

            if (convId) {
              await supabase.from("messages").insert({
                conversation_id: convId,
                contact_id: contact.id,
                direction: "outbound",
                message_type: "template",
                template_name: template_name,
                body: cleanFinalText,
                template_data: {
                  template_name,
                  language_code: executionResult.matched_language || preferredLang,
                  header_type: finalHeaderType,
                  header_media_url: finalMediaUrl,
                  header_filename: finalFilename,
                  variables: rawVars,
                  components,
                },
                status: isSuccess ? "sent" : "failed",
                error_message: metaErrMsg,
                sender_type: "agent",
                meta_message_id: metaMsgId,
              });

              if (isSuccess) {
                const n8nTplContent = `Template Name - ${template_name}\nTemplate Message - ${fullTemplateText}`;
                await appendToN8nChatHistory(supabase, String(contact.phone_number), n8nTplContent);
              }
            }
          } catch (mErr: any) {
            executionResult.meta_error = mErr.message;
          }
        } else {
          executionResult.meta_error = !phoneNumberId || !accessToken
            ? "Meta WhatsApp credentials not configured in Settings"
            : "Recipient contact phone number missing";
        }
      }

      // EXECUTE ACTION 2: CALL (SCHEDULE AI CALL)
      if (follow_up_type === "call" || call_time) {
        const rawTime = call_time || new Date().toISOString();
        const scheduledTime = parseDateToIso(rawTime) || (rawTime ? new Date(rawTime).toISOString() : new Date().toISOString());
        const currentCustomVars = lead?.custom_variables || {};

        if (lead?.id) {
          const isImmediate = new Date(scheduledTime).getTime() <= Date.now() + 60000;
          const initialStatus = isImmediate ? "calling" : "pending";

          // Replace old preferred_call_time and set call_status
          await supabase
            .from("crm_leads")
            .update({
              preferred_call_time: scheduledTime,
              call_status: initialStatus,
              custom_variables: {
                ...currentCustomVars,
                call_preferred_time: scheduledTime,
                preferred_call_time: scheduledTime,
                call_agenda: call_agenda || "",
                call_reason: reason || "",
              },
              updated_at: new Date().toISOString(),
            })
            .eq("id", lead.id);

          // Create CRM Task for tracking
          await supabase.from("crm_tasks").insert({
            lead_id: lead.id,
            title: `AI Call: ${call_agenda || (isImmediate ? "Immediate AI Call" : "Scheduled Follow-up Call")}`,
            due_date: scheduledTime,
            is_completed: false,
          });
          executionResult.call_scheduled_time = scheduledTime;

          // Dispatch team WhatsApp alert for scheduled call
          try {
            await notifyTeamMemberOfScheduledCall(
              supabase,
              metaSettings,
              autoSettings,
              lead,
              contact,
              scheduledTime,
              { call_agenda, reason }
            );
          } catch (tErr) {
            console.error("[process_followup_action] Team call alert error:", tErr);
          }

          // If scheduled for immediate execution (<= now), trigger call directly if auto-calling is enabled!
          if (isImmediate) {
            const { data: elSettings } = await supabase
              .from("elevenlabs_settings")
              .select("*")
              .limit(1)
              .maybeSingle();

            if (elSettings?.is_auto_calling_enabled && elSettings?.api_key && elSettings?.agent_id && elSettings?.agent_phone_number_id) {
              const callRes = await executeElevenLabsCall(lead.id, cleanPhone, elSettings);
              executionResult.immediate_call_dispatched = callRes.success;
              if (callRes.error) {
                executionResult.immediate_call_error = callRes.error;
                if (!callRes.skipped) {
                  await supabase
                    .from("crm_leads")
                    .update({ call_status: "failed", updated_at: new Date().toISOString() })
                    .eq("id", lead.id);
                }
              }
            }
          }
        }
      }

      // EXECUTE SITE VISIT UPDATE IF PROVIDED
      if (site_visit_time && lead?.id) {
        const parsedSvIso = parseDateToIso(site_visit_time) || site_visit_time;
        const currentCustomVars = lead?.custom_variables || {};
        const parsedSv = parseSiteVisitDateTime(site_visit_time);

        await supabase
          .from("crm_leads")
          .update({
            custom_variables: {
              ...currentCustomVars,
              site_visit_time: parsedSvIso,
              site_visit_datetime: parsedSvIso,
              site_visit_scheduled: true,
              ...(parsedSv ? {
                site_visit_date: parsedSv.date,
                site_visit_time_12h: parsedSv.time,
                site_visit_slot: parsedSv.time,
                visit_date: parsedSv.date,
                visit_time: parsedSv.time,
              } : {}),
            },
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id);

        await supabase.from("crm_tasks").insert({
          lead_id: lead.id,
          title: "Site Visit Scheduled",
          due_date: parsedSvIso,
          is_completed: false,
        });
        executionResult.site_visit_time = parsedSvIso;
        if (parsedSv) {
          executionResult.site_visit_date = parsedSv.date;
          executionResult.site_visit_time_12h = parsedSv.time;
        }
      }

      // HANDLE EXPLICIT LEAD STAGE UPDATE (Requested by external agent or post-call webhook)
      let matchedStage: any = null;
      if (incomingStage && typeof incomingStage === "string" && incomingStage.trim()) {
        matchedStage = await resolveStage(incomingStage);
        if (matchedStage && lead?.id) {
          await supabase
            .from("crm_leads")
            .update({ stage_id: matchedStage.id, updated_at: new Date().toISOString() })
            .eq("id", lead.id);
          executionResult.updated_lead_stage = matchedStage.name;
        }
      }

      // EXECUTE ACTION 3: NONE (MOVE LEAD TO DORMANT IF NO EXPLICIT STAGE PROVIDED)
      if (follow_up_type === "none" && !matchedStage) {
        if (lead?.id) {
          const dormantStage = await resolveStage("dormant") || await resolveStage("lost");
          if (dormantStage) {
            await supabase
              .from("crm_leads")
              .update({ stage_id: dormantStage.id, updated_at: new Date().toISOString() })
              .eq("id", lead.id);
            executionResult.moved_to_stage = dormantStage.name;
          }
        }
      }

      // RECORD REASON & NOTE IN INTERNAL CRM NOTES AND LEAD HISTORY
      if (lead?.id) {
        const actionDetails =
          follow_up_type === "template"
            ? `Sent WhatsApp Template: ${template_name || "N/A"}${executionResult.meta_error ? ` (Delivery Issue: ${executionResult.meta_error})` : ""}`
            : follow_up_type === "call"
            ? `Scheduled AI Call at ${call_time || "N/A"}${call_agenda ? ` | Agenda: ${call_agenda}` : ""}`
            : "No action required - Moved lead to Dormant";

        let noteContent = `[Follow-up Action: ${follow_up_type.toUpperCase()}]\n${actionDetails}\nReason: ${reason || "N/A"}\nInternal Note: ${internal_note || "N/A"}`;
        if (matchedStage) {
          noteContent += `\nLead Stage: ${matchedStage.name}`;
        }

        await supabase.from("crm_notes").insert({
          lead_id: lead.id,
          author_name: "AI Follow-up Agent",
          content: noteContent,
        });

        // Append to custom_variables.followup_history for continuous memory
        const existingHistory = Array.isArray(lead.custom_variables?.followup_history)
          ? lead.custom_variables.followup_history
          : [];

        const newEntry = {
          round: existingHistory.length + 1,
          timestamp: new Date().toISOString(),
          follow_up_type,
          template_name: template_name || null,
          call_time: call_time || null,
          preferred_call_time: call_time || null,
          site_visit_time: site_visit_time || null,
          call_agenda: call_agenda || null,
          reason: reason || null,
          internal_note: internal_note || null,
          lead_stage: matchedStage ? matchedStage.name : (lead?.stage?.name || null),
        };

        const parsedSv = site_visit_time ? parseSiteVisitDateTime(site_visit_time) : null;
        const mergedVars = {
          ...(lead.custom_variables || {}),
          ...(follow_up_type === "call" || call_time
            ? { call_preferred_time: call_time, preferred_call_time: call_time, call_agenda: call_agenda || "" }
            : {}),
          ...(site_visit_time
            ? { 
                site_visit_time, 
                site_visit_datetime: site_visit_time, 
                site_visit_scheduled: true,
                ...(parsedSv ? {
                  site_visit_date: parsedSv.date,
                  site_visit_time_12h: parsedSv.time,
                  site_visit_slot: parsedSv.time,
                  visit_date: parsedSv.date,
                  visit_time: parsedSv.time,
                } : {}),
              }
            : {}),
          followup_history: [...existingHistory, newEntry],
        };

        // Check if brochure request was included
        const rawBrochureReq = body.brochure || body.send_brochure || body.brochure_requested || body.presentation;
        if (rawBrochureReq && isAffirmativeBrochureRequest(rawBrochureReq)) {
          const valStr = String(rawBrochureReq).trim().toLowerCase();
          const brochureSavedVal = valStr.includes("sent") ? "Sent" : "Yes";
          mergedVars.brochure = brochureSavedVal;
          mergedVars.send_brochure = brochureSavedVal;
          const bPhone = cleanPhone || contact?.phone_number;
          if (bPhone) {
            console.log(`[process_followup_action] Dispatching brochure PDF to ${bPhone}...`);
            const bRes = await sendBrochurePdfToLead(supabase, bPhone, lead.id, contact?.id, contact?.name);
            executionResult.brochure_sent = bRes.success;
            if (!bRes.success) executionResult.brochure_error = bRes.error;
          }
        }

        await supabase
          .from("crm_leads")
          .update({
            custom_variables: mergedVars,
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id);
      }

      return new Response(JSON.stringify({
        success: true,
        message: `Follow-up action '${follow_up_type}' processed successfully.`,
        execution: executionResult,
        lead_id: lead?.id || null,
        contact_id: contact?.id || null,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action: Inbound Lead Ingestion with Smart Conditional Template Dispatch
    if (
      action === "ingest_lead" ||
      action === "create_lead" ||
      action === "add_lead" ||
      action === "inbound_lead"
    ) {
      const phone_number = body.phone_number || body.phone || body.mobile || body.mobile_number || body.to || headerPhone;
      if (!phone_number) {
        return new Response(JSON.stringify({ error: "Missing required parameter: phone_number (or mobile)" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const parsedPhone = parseAndSanitizePhoneNumber(phone_number);
      const cleanPhone = parsedPhone.primaryPhone;
      const last10 = cleanPhone.slice(-10);

      // 1. Check if contact exists
      let { data: contact } = await supabase
        .from("contacts")
        .select("id, name, phone_number")
        .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
        .maybeSingle();

      let hasPriorChat = false;
      let isNewLead = true;

      // 2. Check if chat history already exists for this contact
      if (contact?.id) {
        const { count: msgCount } = await supabase
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("contact_id", contact.id);

        if (typeof msgCount === "number" && msgCount > 0) {
          hasPriorChat = true;
        }

        const { data: existingLeadRec } = await supabase
          .from("crm_leads")
          .select("id")
          .eq("contact_id", contact.id)
          .maybeSingle();

        if (existingLeadRec) {
          isNewLead = false;
        }
      }

      // 3. Upsert / Create Contact
      const nameComp = extractLeadName(body, contact);
      const contactName = nameComp.fullName || contact?.name || `Lead ${cleanPhone}`;

      if (!contact) {
        const { data: newContact, error: createContactErr } = await supabase
          .from("contacts")
          .insert({
            phone_number: cleanPhone,
            name: contactName,
            last_message_at: new Date().toISOString(),
          })
          .select("id, name, phone_number")
          .single();

        if (createContactErr || !newContact) {
          return new Response(JSON.stringify({ error: `Failed to create contact: ${createContactErr?.message}` }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        contact = newContact;
      } else if (nameComp.fullName && (contact.name !== nameComp.fullName || isGenericLeadName(contact.name))) {
        await supabase
          .from("contacts")
          .update({ name: nameComp.fullName })
          .eq("id", contact.id);
        contact.name = nameComp.fullName;
      }

      // 4. Find or Create CRM Lead
      let { data: curLead } = await supabase
        .from("crm_leads")
        .select("*, contact:contacts(*)")
        .eq("contact_id", contact.id)
        .maybeSingle();

      if (!curLead) {
        let defaultStageId: string | null = null;
        const potentialStage = body.stage || body.stage_slug || body.lead_stage || body.stage_name;
        if (potentialStage) {
          const matchedStage = await resolveStage(String(potentialStage));
          if (matchedStage) defaultStageId = matchedStage.id;
        }
        if (!defaultStageId) {
          const { data: firstStage } = await supabase
            .from("crm_stages")
            .select("id")
            .order("position", { ascending: true })
            .limit(1)
            .maybeSingle();
          defaultStageId = firstStage?.id || null;
        }

        const initialCustomVars: Record<string, unknown> = {};
        if (nameComp.fullName) {
          initialCustomVars.full_name = nameComp.fullName;
          initialCustomVars.first_name = nameComp.firstName;
          initialCustomVars.last_name = nameComp.lastName;
        }
        if (parsedPhone.secondaryPhone) {
          initialCustomVars.secondary_phone = parsedPhone.secondaryPhone;
          initialCustomVars.secondary_phone_number = parsedPhone.secondaryPhone;
          initialCustomVars.alternate_phone = parsedPhone.secondaryPhone;
          initialCustomVars.raw_phone_input = String(phone_number);
        }

        const { data: newLead, error: createLeadErr } = await supabase
          .from("crm_leads")
          .insert({
            contact_id: contact.id,
            stage_id: defaultStageId,
            title: nameComp.fullName || contactName || `Lead - ${cleanPhone}`,
            priority: body.priority || "medium",
            custom_variables: initialCustomVars,
          })
          .select("*, contact:contacts(*)")
          .single();

        if (createLeadErr || !newLead) {
          return new Response(JSON.stringify({ error: `Failed to create CRM lead: ${createLeadErr?.message}` }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        curLead = newLead;
      }

      // 5. Gather incoming variables and apply non-empty merge rules
      const incomingVars: Record<string, unknown> = {};
      if (typeof body.variables === "object" && body.variables !== null) {
        Object.assign(incomingVars, body.variables);
      }
      if (typeof body.custom_variables === "object" && body.custom_variables !== null) {
        Object.assign(incomingVars, body.custom_variables);
      }

      const systemKeys = new Set([
        "action", "phone_number", "phone", "mobile", "mobile_number", "to",
        "template_name", "template", "template_variables",
        "variables", "custom_variables", "stage", "stage_slug", "stage_id", "lead_id"
      ]);

      for (const [key, val] of Object.entries(body)) {
        if (!systemKeys.has(key) && incomingVars[key] === undefined) {
          incomingVars[key] = val;
        }
      }

      const leadUpdates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      const dedicatedColumns = new Set([
        "budget",
        "configuration",
        "preferred_location",
        "timeline",
        "priority",
        "preferred_call_time",
        "property_type",
        "title",
      ]);

      const existingCustomVars: Record<string, unknown> = 
        (curLead?.custom_variables && typeof curLead.custom_variables === "object")
          ? { ...curLead.custom_variables }
          : {};

      const isEmptyValue = (val: unknown): boolean => {
        if (val === null || val === undefined) return true;
        if (typeof val === "string" && val.trim() === "") return true;
        if (Array.isArray(val) && val.length === 0) return true;
        return false;
      };

      let ingestCallTime: string | null = null;
      let ingestSiteVisitTime: string | null = null;
      for (const [rawKey, rawVal] of Object.entries(incomingVars)) {
        if (isEmptyValue(rawVal)) continue;

        const key = rawKey.trim();
        const valStr = typeof rawVal === "string" ? rawVal.trim() : rawVal;

        const isCallKey = key === "preferred_call_time" || 
                          key === "preffered_call_time" || 
                          key === "call_preferred_time" || 
                          key === "next_call_time" || 
                          key === "call_time";

        const isSiteVisitKey = key === "site_visit_time" || 
                               key === "site_visit_datetime" || 
                               key === "site_visit";

        if (isCallKey) {
          const parsedIso = parseDateToIso(valStr);
          if (parsedIso) {
            ingestCallTime = parsedIso;
            leadUpdates.preferred_call_time = parsedIso;
            existingCustomVars.preferred_call_time = parsedIso;
            existingCustomVars.call_preferred_time = parsedIso;
          }
        } else if (isSiteVisitKey) {
          const parsedIso = parseDateToIso(valStr);
          ingestSiteVisitTime = parsedIso || String(valStr);
          existingCustomVars.site_visit_time = ingestSiteVisitTime;
          existingCustomVars.site_visit_datetime = ingestSiteVisitTime;
          existingCustomVars.site_visit_scheduled = true;
        } else if (dedicatedColumns.has(key)) {
          leadUpdates[key] = valStr;
        } else {
          existingCustomVars[key] = valStr;
        }
      }

      if (body.stage_id) {
        leadUpdates.stage_id = body.stage_id;
      } else if (body.stage || body.stage_slug || body.lead_stage) {
        const stageToResolve = body.stage || body.stage_slug || body.lead_stage;
        const matched = await resolveStage(String(stageToResolve));
        if (matched) leadUpdates.stage_id = matched.id;
      }

      // Explicitly store full_name, first_name, and last_name in custom_variables and title
      if (nameComp.fullName) {
        existingCustomVars.full_name = nameComp.fullName;
        existingCustomVars.first_name = nameComp.firstName;
        existingCustomVars.last_name = nameComp.lastName;
        leadUpdates.title = nameComp.fullName;
      }

      if (parsedPhone.secondaryPhone) {
        existingCustomVars.secondary_phone = parsedPhone.secondaryPhone;
        existingCustomVars.secondary_phone_number = parsedPhone.secondaryPhone;
        existingCustomVars.alternate_phone = parsedPhone.secondaryPhone;
        existingCustomVars.raw_phone_input = String(phone_number);
      }

      leadUpdates.custom_variables = existingCustomVars;

      // Persist lead updates
      const { data: updatedLead } = await supabase
        .from("crm_leads")
        .update(leadUpdates)
        .eq("id", curLead.id)
        .select("*, contact:contacts(*), stage:crm_stages(*)")
        .single();

      // Trigger Team WhatsApp Appointment Alert if call or site visit was scheduled/updated
      let ingestTeamAlertResult: any = null;
      if (ingestCallTime) {
        try {
          ingestTeamAlertResult = await notifyTeamMembersOfAppointment(
            supabase,
            metaSettings,
            autoSettings,
            updatedLead || curLead,
            contact,
            "call",
            ingestCallTime,
            incomingVars
          );
        } catch (tErr) {
          console.error("[ingest_lead] Team call alert error:", tErr);
        }
      }
      if (ingestSiteVisitTime) {
        try {
          const svRes = await notifyTeamMembersOfAppointment(
            supabase,
            metaSettings,
            autoSettings,
            updatedLead || curLead,
            contact,
            "site_visit",
            ingestSiteVisitTime,
            incomingVars
          );
          if (!ingestTeamAlertResult) ingestTeamAlertResult = svRes;
        } catch (tErr) {
          console.error("[ingest_lead] Team site visit alert error:", tErr);
        }
      }

      // 6. Conditional Template Sending Logic
      const templateName = body.template_name || body.template;
      let templateSent = false;
      let templateSkipReason: string | null = null;
      let templateDispatchResult: any = null;

      if (templateName) {
        if (hasPriorChat) {
          // Rule: If lead already has previous chat history, DO NOT send template!
          templateSent = false;
          templateSkipReason = "Lead already has previous chat history in the system; template dispatch skipped to prevent duplicate messaging.";
        } else {
          try {
            const phoneNumberId = metaSettings?.phone_number_id;
            const accessToken = metaSettings?.access_token;

            if (!phoneNumberId || !accessToken) {
              templateSent = false;
              templateSkipReason = "Meta WhatsApp credentials not configured in system.";
            } else {
              const { data: tplMapping } = await supabase
                .from("template_mappings")
                .select("*")
                .eq("template_name", templateName)
                .maybeSingle();

              const finalHeaderType = (body.header_type || tplMapping?.header_type || "NONE").toUpperCase();
              const rawMediaUrl = body.header_media_url || body.media_url || tplMapping?.header_media_url || null;
              const finalFilename = body.header_filename || body.filename || tplMapping?.header_filename || "Document.pdf";

              let finalMediaUrl: string | null = null;
              if (typeof rawMediaUrl === "string" && (rawMediaUrl.startsWith("http://") || rawMediaUrl.startsWith("https://"))) {
                finalMediaUrl = rawMediaUrl.trim();
              }

              const resolvedComponents: Array<Record<string, unknown>> = [];

              if (finalMediaUrl && (finalHeaderType === "IMAGE" || finalHeaderType === "DOCUMENT" || finalHeaderType === "VIDEO")) {
                if (finalHeaderType === "IMAGE") {
                  resolvedComponents.push({
                    type: "header",
                    parameters: [{ type: "image", image: { link: finalMediaUrl } }],
                  });
                } else if (finalHeaderType === "DOCUMENT") {
                  resolvedComponents.push({
                    type: "header",
                    parameters: [{ type: "document", document: { link: finalMediaUrl, filename: finalFilename } }],
                  });
                } else if (finalHeaderType === "VIDEO") {
                  resolvedComponents.push({
                    type: "header",
                    parameters: [{ type: "video", video: { link: finalMediaUrl } }],
                  });
                }
              }

              // 6. Dynamic Template Variable Resolution & Verification
              const expectedVarCount = await getTemplateExpectedVarCount(
                metaSettings?.waba_id,
                accessToken,
                templateName,
                typeof body.expected_variables_count === "number" ? body.expected_variables_count : null
              );

              const explicitTplVars = (typeof body.template_variables === "object" && body.template_variables !== null)
                ? body.template_variables
                : (typeof body.variables === "object" && body.variables !== null)
                ? body.variables
                : null;

              let templateVars = explicitTplVars;
              const autoResolved: Record<string, string> = {};

              const resolvedFullName = nameComp.fullName || contactName || updatedLead?.title || "";
              const resolvedFirstName = nameComp.firstName || (resolvedFullName ? resolvedFullName.split(/\s+/)[0] : "Customer");
              const resolvedLastName = nameComp.lastName || (resolvedFullName && resolvedFullName.split(/\s+/).length > 1 ? resolvedFullName.split(/\s+/).slice(1).join(" ") : "");

              if (expectedVarCount === 0) {
                templateVars = {};
              } else if (tplMapping?.variable_mappings && Object.keys(tplMapping.variable_mappings).length > 0) {
                const mappingObj = tplMapping.variable_mappings;
                const fallbackObj = tplMapping.fallback_values || {};
                const keys = Object.keys(mappingObj).sort((a: string, b: string) => parseInt(a, 10) - parseInt(b, 10));

                for (const k of keys) {
                  const mappedField = mappingObj[k];
                  const fb = fallbackObj[k] || "";
                  let val: string | null = null;

                  // 1. Check if caller passed an explicit variable for this numeric slot (e.g. template_variables["1"] or variables["1"])
                  if (explicitTplVars && explicitTplVars[k] !== undefined && explicitTplVars[k] !== null && String(explicitTplVars[k]).trim()) {
                    val = String(explicitTplVars[k]).trim();
                  }

                  // 2. Resolve mapped field dynamically
                  if (!val) {
                    if (mappedField?.startsWith("static:")) {
                      val = mappedField.slice(7);
                    } else if (mappedField === "first_name") {
                      val = resolvedFirstName;
                    } else if (mappedField === "full_name" || mappedField === "name") {
                      val = resolvedFullName;
                    } else if (mappedField === "last_name") {
                      val = resolvedLastName;
                    } else if (mappedField === "phone_number") {
                      val = cleanPhone;
                    } else if (mappedField === "budget") {
                      val = String(updatedLead?.budget || existingCustomVars.budget || "");
                    } else if (mappedField === "configuration") {
                      val = String(updatedLead?.configuration || existingCustomVars.configuration || "");
                    } else if (mappedField === "preferred_location") {
                      val = String(updatedLead?.preferred_location || existingCustomVars.preferred_location || "");
                    } else if (mappedField === "preferred_call_time") {
                      val = String(updatedLead?.preferred_call_time || existingCustomVars.preferred_call_time || "");
                    } else if (mappedField) {
                      // Fuzzy lookup across incoming payload & lead custom variables
                      val = findVariableValue(mappedField, incomingVars, existingCustomVars);
                    }
                  }

                  autoResolved[k] = (val && String(val).trim()) ? String(val).trim() : (fb || (k === "1" ? resolvedFirstName : "-"));
                }
                templateVars = autoResolved;
              } else if (explicitTplVars && typeof explicitTplVars === "object") {
                const numericKeys = Object.keys(explicitTplVars).filter(k => /^\d+$/.test(k)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
                if (numericKeys.length > 0) {
                  const resolvedNum: Record<string, string> = {};
                  numericKeys.forEach(k => {
                    resolvedNum[k] = String(explicitTplVars[k] || "-").trim();
                  });
                  templateVars = resolvedNum;
                } else {
                  // Named variables without template mapping: Map slot 1 to first_name/full_name, sequential slots to other variables
                  const resolvedNamed: Record<string, string> = {};
                  resolvedNamed["1"] = resolvedFirstName;
                  let slotIndex = 2;
                  for (const [vKey, vVal] of Object.entries(explicitTplVars)) {
                    if (["full_name", "first_name", "last_name", "name"].includes(vKey.toLowerCase())) continue;
                    if (vVal !== undefined && vVal !== null && String(vVal).trim()) {
                      resolvedNamed[String(slotIndex)] = String(vVal).trim();
                      slotIndex++;
                    }
                  }
                  templateVars = resolvedNamed;
                }
              } else {
                autoResolved["1"] = resolvedFirstName;
                templateVars = autoResolved;
              }

              const paramList: Array<{ type: string; text: string }> = [];
              if (Array.isArray(templateVars)) {
                templateVars.forEach((v) => paramList.push({ type: "text", text: String(v || "-") }));
              } else if (typeof templateVars === "object" && templateVars !== null) {
                const keys = Object.keys(templateVars).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
                keys.forEach((k) => paramList.push({ type: "text", text: String(templateVars[k] || "-") }));
              }

              if (expectedVarCount === 0) {
                // Zero-variable template: Never push body component
              } else if (paramList.length > 0) {
                if (expectedVarCount !== null && expectedVarCount > 0) {
                  while (paramList.length < expectedVarCount) {
                    paramList.push({ type: "text", text: "-" });
                  }
                  if (paramList.length > expectedVarCount) {
                    paramList.length = expectedVarCount;
                  }
                }
                resolvedComponents.push({
                  type: "body",
                  parameters: paramList,
                });
              }

              console.log(`[ingest_lead] Template '${templateName}' dispatching to ${cleanPhone} with parameters:`, JSON.stringify(paramList));

              const preferredLang = body.language_code || body.language || tplMapping?.language || (templateName === "welcome_final_u" ? "en_IN" : "en");
              const candidateLangs = [preferredLang, "en_IN", "en", "en_US"];
              const uniqueLangs = Array.from(new Set(candidateLangs));

              let metaRes: any = null;
              let metaData: any = null;
              let matchedLang = preferredLang;

              for (const lang of uniqueLangs) {
                metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
                  method: "POST",
                  headers: {
                    "Authorization": `Bearer ${accessToken}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    messaging_product: "whatsapp",
                    to: cleanPhone,
                    type: "template",
                    template: {
                      name: templateName,
                      language: { code: lang },
                      components: resolvedComponents,
                    },
                  }),
                });

                metaData = await metaRes.json();
                if (metaRes.ok) {
                  matchedLang = lang;
                  break;
                }
              }

              if (metaRes && metaRes.ok) {
                templateSent = true;
                const metaMsgId = metaData.messages?.[0]?.id;
                const nowIso = new Date().toISOString();
                const fullTplText = await resolveTemplateFullText(
                  metaSettings?.waba_id,
                  accessToken,
                  templateName,
                  templateVars || null,
                  `[Template: ${templateName}]`
                );

                const { data: conv } = await supabase
                  .from("conversations")
                  .select("id")
                  .eq("contact_id", contact.id)
                  .maybeSingle();

                let activeConvId = conv?.id;
                if (!activeConvId) {
                  const { data: newConv } = await supabase
                    .from("conversations")
                    .insert({
                      contact_id: contact.id,
                      last_message_text: fullTplText,
                      status: "open",
                      last_message_at: nowIso,
                    })
                    .select("id")
                    .single();
                  activeConvId = newConv?.id;
                } else {
                  await supabase
                    .from("conversations")
                    .update({
                      last_message_text: fullTplText,
                      last_message_at: nowIso,
                    })
                    .eq("id", activeConvId);
                }

                if (activeConvId) {
                  await supabase.from("messages").insert({
                    conversation_id: activeConvId,
                    contact_id: contact.id,
                    meta_message_id: metaMsgId,
                    direction: "outbound",
                    sender_type: "agent",
                    message_type: "template",
                    body: fullTplText,
                    template_name: templateName,
                    template_data: {
                      language: matchedLang,
                      components: resolvedComponents,
                      variables: templateVars || null,
                    },
                    status: "sent",
                  });
                }

                templateDispatchResult = {
                  meta_message_id: metaMsgId,
                  language: matchedLang,
                };
              } else {
                templateSent = false;
                templateSkipReason = `Meta API error: ${metaData?.error?.message || "Failed to send template"}`;
              }
            }
          } catch (tErr: any) {
            console.error("Error sending template in ingest_lead:", tErr);
            templateSent = false;
            templateSkipReason = `Template dispatch error: ${tErr?.message || tErr}`;
          }
        }
      }

      return new Response(JSON.stringify({
        success: true,
        lead_id: curLead.id,
        contact_id: contact.id,
        is_new_lead: isNewLead,
        has_prior_chat: hasPriorChat,
        template_sent: templateSent,
        template_name: templateName || null,
        skip_reason: templateSkipReason,
        lead: {
          id: curLead.id,
          title: updatedLead?.title,
          stage_id: updatedLead?.stage_id,
          stage_name: updatedLead?.stage?.name,
          configuration: updatedLead?.configuration,
          budget: updatedLead?.budget,
          preferred_location: updatedLead?.preferred_location,
          custom_variables: updatedLead?.custom_variables,
        },
        template_result: templateDispatchResult,
        team_call_alert: ingestTeamAlertResult || undefined,
        message: templateSent
          ? `Lead ingested and WhatsApp template '${templateName}' dispatched successfully.`
          : (templateSkipReason || "Lead ingested successfully.")
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 5: Update CRM Lead Variables & Pipeline Stage (Dynamic Arbitrary Keys)
    if (
      action === "update_lead" ||
      action === "update_crm_lead" ||
      action === "update_variables" ||
      action === "sync_lead_variables" ||
      action === "sync_lead_intelligence" ||
      action === "update_lead_stage" ||
      action === "update_stage"
    ) {
      const phone_number = body.phone_number || body.phone || body.mobile || body.mobile_number || body.to || headerPhone;
      const lead_id = body.lead_id || headerLeadId;
      const stage_slug = body.stage_slug || headerStageSlug;
      const stage_id = body.stage_id || headerStageId;

      let targetLeadId = lead_id;

      if (!targetLeadId && phone_number) {
        const cleanPhone = parseAndSanitizePhoneNumber(phone_number).primaryPhone;
        const last10 = cleanPhone.slice(-10);
        let { data: contact } = await supabase
          .from("contacts")
          .select("id")
          .or(`phone_number.eq.${cleanPhone},phone_number.ilike.%${last10}%`)
          .maybeSingle();

        if (!contact) {
          const { data: newContact } = await supabase
            .from("contacts")
            .insert({ phone_number: cleanPhone, name: body.name || body.full_name || `Lead ${cleanPhone}` })
            .select("id")
            .single();
          contact = newContact;
        }

        if (contact) {
          let { data: lead } = await supabase
            .from("crm_leads")
            .select("id")
            .eq("contact_id", contact.id)
            .maybeSingle();

          if (!lead) {
            const { data: defaultStage } = await supabase
              .from("crm_stages")
              .select("id")
              .order("position", { ascending: true })
              .limit(1)
              .maybeSingle();

            const { data: newLead } = await supabase
              .from("crm_leads")
              .insert({
                contact_id: contact.id,
                stage_id: defaultStage?.id || null,
                title: body.name || body.full_name || `Lead - ${cleanPhone}`,
                priority: "medium",
                custom_variables: {},
              })
              .select("id")
              .single();
            lead = newLead;
          }

          targetLeadId = lead?.id;
        }
      }

      if (!targetLeadId) {
        return new Response(JSON.stringify({ error: "Lead not found for provided phone_number or lead_id" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Fetch the current lead with all its existing data
      const { data: curLead, error: fetchLeadErr } = await supabase
        .from("crm_leads")
        .select("*, contact:contacts(*)")
        .eq("id", targetLeadId)
        .single();

      if (fetchLeadErr || !curLead) {
        return new Response(JSON.stringify({ error: "Lead not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Helper to test if a value is considered "empty"
      // Rule: Empty strings, null, undefined, or empty arrays do NOT overwrite existing values.
      const isEmptyValue = (val: unknown): boolean => {
        if (val === null || val === undefined) return true;
        if (typeof val === "string" && val.trim() === "") return true;
        if (Array.isArray(val) && val.length === 0) return true;
        return false;
      };

      // Gather ALL incoming variables without predefined restrictions
      // Can be in body.variables, body.custom_variables, or directly at top-level of body
      const incomingVars: Record<string, unknown> = {};

      if (typeof body.variables === "object" && body.variables !== null) {
        Object.assign(incomingVars, body.variables);
      }
      if (typeof body.custom_variables === "object" && body.custom_variables !== null) {
        Object.assign(incomingVars, body.custom_variables);
      }

      // Also grab any top-level properties that aren't system keys
      const systemKeys = new Set(["action", "phone_number", "phone", "mobile", "mobile_number", "lead_id", "stage_slug", "stage_id", "variables", "custom_variables"]);
      for (const [key, val] of Object.entries(body)) {
        if (!systemKeys.has(key) && incomingVars[key] === undefined) {
          incomingVars[key] = val;
        }
      }

      const alertKey = Deno.env.get("LIVMORE_REQUIREMENT_AGENT_KEY");
      const trustedRequirementUpdate = Boolean(alertKey && req.headers.get("x-requirement-alert-key") === alertKey);
      const capturedFields = trustedRequirementUpdate ? extractRequirementFields(incomingVars) : {};
      if (trustedRequirementUpdate) {
        for (const [column, field] of [
          ["property_type", "property_type"], ["configuration", "configuration"],
          ["budget", "budget"], ["preferred_location", "location"], ["timeline", "timeline"],
        ]) {
          if (capturedFields[field]) incomingVars[column] = capturedFields[field];
        }
      }

      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      // Handle stage update if provided from ANY source (top-level or nested in variables/custom_variables)
      if (stage_id && !isEmptyValue(stage_id)) {
        updates.stage_id = stage_id;
      } else {
        const potentialStage =
          stage_slug ||
          body.lead_stage ||
          body.stage ||
          body.stage_name ||
          body.leadStage ||
          body.pipeline_stage ||
          body.conversation_stage ||
          incomingVars.lead_stage ||
          incomingVars.stage ||
          incomingVars.stage_name ||
          incomingVars.leadStage ||
          incomingVars.pipeline_stage ||
          incomingVars.conversation_stage;

        if (potentialStage && !isEmptyValue(potentialStage)) {
          const matched = await resolveStage(String(potentialStage));
          if (matched) {
            updates.stage_id = matched.id;
            incomingVars.lead_stage = matched.name;
          }
        }
      }

      // Dedicated column set on crm_leads table
      const dedicatedColumns = new Set([
        "budget",
        "configuration",
        "preferred_location",
        "timeline",
        "priority",
        "preferred_call_time",
        "preffered_call_time",
        "call_preferred_time",
        "next_call_time",
        "call_time",
        "property_type",
        "title",
      ]);

      // Copy existing custom variables
      const existingCustomVars: Record<string, unknown> = 
        (curLead.custom_variables && typeof curLead.custom_variables === "object")
          ? { ...curLead.custom_variables }
          : {};

      // Process each incoming variable according to user's exact rule:
      // 1. If key exists and new value is non-empty -> replace value.
      // 2. If key exists and new value is empty -> DO NOT change existing value (preserve it).
      // 3. If key is new and new value is non-empty -> add key & value.
      // 4. Do not duplicate keys!
      let callScheduleTime: string | null = null;
      let siteVisitScheduleTime: string | null = null;
      let rawSiteVisitInput: unknown = null;
      let shouldSendBrochure = false;

      for (const [rawKey, val] of Object.entries(incomingVars)) {
        const key = rawKey.trim();
        if (!key) continue;

        const isCallKey = key === "preferred_call_time" || 
                          key === "preffered_call_time" || 
                          key === "call_preferred_time" || 
                          key === "next_call_time" || 
                          key === "call_time";

        const isSiteVisitKey = key === "site_visit_time" || 
                               key === "site_visit_datetime" || 
                               key === "site_visit";

        const isBrochureKey = key === "brochure" || 
                              key === "send_brochure" || 
                              key === "brochure_requested" || 
                              key === "presentation" || 
                              key === "sales_presentation";

        if (isCallKey) {
          if (!isEmptyValue(val)) {
            const parsedIso = parseDateToIso(val);
            if (parsedIso) {
              callScheduleTime = parsedIso;
            }
          }
        } else if (isSiteVisitKey) {
          if (!isEmptyValue(val)) {
            rawSiteVisitInput = val;
            const parsedIso = parseDateToIso(val);
            siteVisitScheduleTime = parsedIso || String(val);
          }
        } else if (isBrochureKey) {
          if (!isEmptyValue(val)) {
            if (isAffirmativeBrochureRequest(val)) {
              const valStr = String(val).trim().toLowerCase();
              const brochureSavedVal = valStr.includes("sent") ? "Sent" : "Yes";
              existingCustomVars.brochure = brochureSavedVal;
              existingCustomVars.send_brochure = brochureSavedVal;
              shouldSendBrochure = true;
            } else {
              existingCustomVars[key] = val;
            }
          }
        } else if (dedicatedColumns.has(key)) {
          // If non-empty, update dedicated column
          if (!isEmptyValue(val)) {
            if (key === "priority") {
              const p = String(val).toLowerCase();
              if (["low", "medium", "high", "urgent"].includes(p)) {
                updates.priority = p;
              }
            } else {
              updates[key] = val;
              existingCustomVars[key] = val;
            }
          }
        } else {
          // Dynamic variable received via API
          if (!isEmptyValue(val)) {
            existingCustomVars[key] = val;
          }
        }
      }

      // Handle Call Scheduling ONCE per request
      if (callScheduleTime) {
        updates.preferred_call_time = callScheduleTime;
        existingCustomVars.preferred_call_time = callScheduleTime;
        existingCustomVars.call_preferred_time = callScheduleTime;
        delete existingCustomVars.preffered_call_time;

        const isImmediate = new Date(callScheduleTime).getTime() <= Date.now() + 60000;

        if (isImmediate) {
          // Immediate call: mark as 'calling' so background dispatcher does not double-call
          updates.call_status = "calling";

          await supabase.from("crm_tasks").insert({
            lead_id: targetLeadId,
            title: "AI Call: Immediate Call (Requested by Lead)",
            due_date: callScheduleTime,
            is_completed: false,
          });

          // Dispatch call directly if auto-calling enabled
          const { data: elSettings } = await supabase
            .from("elevenlabs_settings")
            .select("*")
            .limit(1)
            .maybeSingle();

          if (elSettings?.is_auto_calling_enabled && elSettings?.api_key && elSettings?.agent_id && elSettings?.agent_phone_number_id) {
            const targetPhone = curLead.contact?.phone_number || parseAndSanitizePhoneNumber(phone_number).primaryPhone;
            if (targetPhone) {
              const callResult = await executeElevenLabsCall(targetLeadId, targetPhone, elSettings);
              if (!callResult.success && !callResult.skipped) {
                updates.call_status = "failed"; // Single attempt: if failed, remains failed
              } else if (callResult.success) {
                updates.call_status = "calling";
              }
            }
          }
        } else {
          // Future scheduled call: arm with 'pending' so auto-dispatcher triggers when due
          updates.call_status = "pending";

          await supabase.from("crm_tasks").insert({
            lead_id: targetLeadId,
            title: "AI Call: Scheduled Follow-up Call",
            due_date: callScheduleTime,
            is_completed: false,
          });
        }
      }

      // Handle Site Visit ONCE per request
      if (siteVisitScheduleTime) {
        existingCustomVars.site_visit_time = siteVisitScheduleTime;
        existingCustomVars.site_visit_datetime = siteVisitScheduleTime;
        existingCustomVars.site_visit_scheduled = true;

        const parsedSv = parseSiteVisitDateTime(rawSiteVisitInput) || parseSiteVisitDateTime(siteVisitScheduleTime);
        if (parsedSv) {
          existingCustomVars.site_visit_date = parsedSv.date;
          existingCustomVars.site_visit_time_12h = parsedSv.time;
          existingCustomVars.site_visit_slot = parsedSv.time;
          existingCustomVars.visit_date = parsedSv.date;
          existingCustomVars.visit_time = parsedSv.time;
        }

        await supabase.from("crm_tasks").insert({
          lead_id: targetLeadId,
          title: "Site Visit Scheduled",
          due_date: siteVisitScheduleTime,
          is_completed: false,
        });
      }

      // Handle Brochure Delivery ONCE per request
      let brochureDispatchResult: any = null;
      if (shouldSendBrochure) {
        const targetPhone = curLead.contact?.phone_number || (phone_number ? String(phone_number).replace(/\D/g, "") : "");
        if (targetPhone) {
          console.log(`[update_lead] Auto-delivering Arcadia Brochure PDF to ${targetPhone}...`);
          brochureDispatchResult = await sendBrochurePdfToLead(
            supabase,
            targetPhone,
            targetLeadId,
            curLead.contact_id,
            curLead.contact?.name || curLead.title
          );
        }
      }

      // Always strip out first_inquiry from variables
      delete existingCustomVars.first_inquiry;

      // Check if customer name was provided in update payload
      const updateNameComp = extractLeadName(body, curLead.contact);
      if (updateNameComp.fullName) {
        existingCustomVars.full_name = updateNameComp.fullName;
        existingCustomVars.first_name = updateNameComp.firstName;
        existingCustomVars.last_name = updateNameComp.lastName;
        updates.title = updateNameComp.fullName;

        if (curLead.contact_id) {
          await supabase
            .from("contacts")
            .update({ name: updateNameComp.fullName })
            .eq("id", curLead.contact_id);
        }
      }

      updates.custom_variables = existingCustomVars;

      const shouldReturnFull = body.return_full === true || body.include_full_lead === true;
      const selectQuery = shouldReturnFull 
        ? "*, contact:contacts(*), stage:crm_stages(*)" 
        : "id, title, preferred_call_time, call_status";

      const { data: updatedLead, error: updateErr } = await supabase
        .from("crm_leads")
        .update(updates)
        .eq("id", targetLeadId)
        .select(selectQuery)
        .single();

      if (updateErr) {
        return new Response(JSON.stringify({ success: false, error: updateErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Notify Team Members via WhatsApp when call time or site visit is scheduled or updated
      if (Object.keys(capturedFields).length && curLead.contact?.custom_variables?.whatsapp_permission !== "opted_out") {
        try {
          const { data: inbound } = await supabase.from("messages").select("id")
            .eq("contact_id", curLead.contact_id).eq("direction", "inbound")
            .gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString()).limit(1).maybeSingle();
          if (inbound) {
            const { error } = await supabase.rpc("livmore_capture_requirement", {
              p_lead_id: targetLeadId, p_fields: capturedFields,
            });
            if (error) throw error;
          }
        } catch (alertError) {
          console.error("Requirement alert processing failed", alertError);
        }
      }
      let teamAlertResult: any = null;
      if (callScheduleTime) {
        try {
          teamAlertResult = await notifyTeamMembersOfAppointment(
            supabase,
            metaSettings,
            autoSettings,
            { ...curLead, ...updates, custom_variables: existingCustomVars },
            curLead.contact,
            "call",
            callScheduleTime,
            incomingVars
          );
          if (trustedRequirementUpdate && teamAlertResult?.success) {
            // The callback alert already gave sales the lead details.
            const { error: recordError } = await supabase.from("livmore_requirements")
              .upsert({ lead_id: targetLeadId, fields: {} }, { onConflict: "lead_id", ignoreDuplicates: true });
            if (recordError) throw recordError;
            const { error: closeError } = await supabase.from("livmore_requirements")
              .update({ processed_at: new Date().toISOString() })
              .eq("lead_id", targetLeadId).is("processed_at", null);
            if (closeError) throw closeError;
          }
        } catch (alertErr) {
          console.error("[update_lead] Team call notification error:", alertErr);
        }
      }

      if (siteVisitScheduleTime) {
        try {
          const svAlertRes = await notifyTeamMembersOfAppointment(
            supabase,
            metaSettings,
            autoSettings,
            { ...curLead, ...updates, custom_variables: existingCustomVars },
            curLead.contact,
            "site_visit",
            siteVisitScheduleTime,
            incomingVars
          );
          if (!teamAlertResult) teamAlertResult = svAlertRes;
        } catch (alertErr) {
          console.error("[update_lead] Team site visit notification error:", alertErr);
        }
      }

      return new Response(JSON.stringify({ 
        success: true, 
        message: "Lead variables synchronized successfully",
        lead_id: targetLeadId,
        lead: shouldReturnFull ? updatedLead : undefined,
        variables_updated: Object.keys(incomingVars),
        brochure_dispatched: shouldSendBrochure ? (brochureDispatchResult?.success ?? false) : undefined,
        team_call_alert: teamAlertResult || undefined,
        team_appointment_alert: teamAlertResult || undefined,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Helper: Execute complete ElevenLabs outbound AI call flow
    async function executeElevenLabsCall(
      targetLeadId?: string,
      targetPhoneNumber?: string,
      cachedSettings?: any
    ) {
      // 1. Resolve ElevenLabs settings
      let elSettings = cachedSettings;
      if (!elSettings) {
        const { data: fetchedSettings } = await supabase
          .from("elevenlabs_settings")
          .select("*")
          .limit(1)
          .maybeSingle();
        elSettings = fetchedSettings;
      }

      if (!elSettings?.api_key || !elSettings?.agent_id || !elSettings?.agent_phone_number_id) {
        return {
          success: false,
          error: "ElevenLabs credentials not configured. Please enter API Key, Agent ID, and Phone Number ID in ElevenLabs Setup.",
        };
      }

      let targetLead = null;
      let targetPhone = targetPhoneNumber;

      if (targetLeadId) {
        const { data: lead } = await supabase
          .from("crm_leads")
          .select("*, contact:contacts(*)")
          .eq("id", targetLeadId)
          .single();
        targetLead = lead;
        targetPhone = targetPhone || lead?.contact?.phone_number;
      } else if (targetPhoneNumber) {
        const clean = targetPhoneNumber.replace(/\D/g, "");
        const { data: contact } = await supabase
          .from("contacts")
          .select("id, name, phone_number")
          .or(`phone_number.eq.${clean},phone_number.ilike.%${clean.slice(-10)}%`)
          .maybeSingle();
        if (contact) {
          const { data: lead } = await supabase
            .from("crm_leads")
            .select("*, contact:contacts(*)")
            .eq("contact_id", contact.id)
            .maybeSingle();
          targetLead = lead;
        }
      }

      if (!targetPhone) {
        const err = "No recipient phone number provided or found for lead.";
        if (targetLead?.id) {
          await supabase.from("call_logs").insert({
            lead_id: targetLead.id,
            contact_id: targetLead.contact_id || null,
            to_number: "Unknown",
            status: "failed",
            summary: `Dispatch failed: ${err}`,
            analysis: { error: err },
          });
          await supabase.from("crm_leads").update({ call_status: "failed", updated_at: new Date().toISOString() }).eq("id", targetLead.id);
        }
        return { success: false, error: err };
      }

      // Format recipient phone number into strict E.164 (e.g. +91...)
      let formattedPhone = targetPhone.trim();
      const cleanedDigits = formattedPhone.replace(/\D/g, "");
      if (formattedPhone.startsWith("+")) {
        formattedPhone = `+${cleanedDigits}`;
      } else {
        if (cleanedDigits.length === 10) {
          formattedPhone = `+91${cleanedDigits}`;
        } else if (cleanedDigits.length === 12 && cleanedDigits.startsWith("91")) {
          formattedPhone = `+${cleanedDigits}`;
        } else {
          formattedPhone = `+${cleanedDigits}`;
        }
      }

      // Concurrency Guard: Never place a call if another call is currently active/in-progress for this phone number or lead!
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const leadIdClause = targetLead?.id ? `lead_id.eq.${targetLead.id}` : `to_number.eq.${formattedPhone}`;
      const { data: activeCall } = await supabase
        .from("call_logs")
        .select("id, status, created_at")
        .or(`to_number.eq.${formattedPhone},${leadIdClause}`)
        .in("status", ["in-progress", "calling"])
        .gte("created_at", tenMinutesAgo)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (activeCall) {
        console.warn(`Call skipped: A call (${activeCall.id}) is already active/in-progress for ${formattedPhone}.`);
        return {
          success: false,
          error: `A call is already active/in-progress for this contact. Skipping duplicate call.`,
          skipped: true,
        };
      }

      // Step 1: Parse Name into full_name, first_name, last_name
      const rawName = (targetLead?.contact?.name || targetLead?.title || "").trim();
      let fullName = rawName || "Not available";
      let firstName = "Not available";
      let lastName = "Not available";

      if (rawName && rawName.toLowerCase() !== "unknown contact" && rawName.toLowerCase() !== "valued client") {
        const parts = rawName.split(/\s+/).filter(Boolean);
        if (parts.length === 1) {
          firstName = parts[0];
          lastName = "Not available";
        } else if (parts.length > 1) {
          firstName = parts[0];
          lastName = parts.slice(1).join(" ");
        }
      }

      // Step 2: Generate or retrieve WhatsApp Chat Summary (whatsapp_chat_summary)
      let whatsapp_chat_summary = "No previous WhatsApp chat history available.";
      const targetContactId = targetLead?.contact_id || targetLead?.contact?.id;

      if (targetContactId) {
        try {
          const { data: chatMessages } = await supabase
            .from("messages")
            .select("sender_type, direction, body, created_at")
            .eq("contact_id", targetContactId)
            .order("created_at", { ascending: true })
            .limit(100);

          if (chatMessages && chatMessages.length > 0) {
            const meaningfulMessages = chatMessages.filter(
              (m: any) => m.body && typeof m.body === "string" && m.body.trim().length > 0
            );

            if (meaningfulMessages.length > 0) {
              const formattedChat = meaningfulMessages
                .map((m: any) => {
                  const isCustomer = m.sender_type === "user" || m.direction === "inbound";
                  const role = isCustomer ? "CUSTOMER (Buyer Inquiry)" : "SALES AGENT (Company / Bot Response)";
                  return `[${role}]: ${m.body.trim()}`;
                })
                .join("\n");

              // If OpenAI API Key is provided, generate a structured briefing using GPT-4o-mini
              if (elSettings?.openai_api_key && elSettings.openai_api_key.trim().length > 0) {
                try {
                  const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
                    method: "POST",
                    headers: {
                      "Authorization": `Bearer ${elSettings.openai_api_key.trim()}`,
                      "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                      model: "gpt-4o-mini",
                      messages: [
                        {
                          role: "system",
                          content:
                            `You are an expert real estate sales briefing assistant. Summarize the following WhatsApp chat into a concise, high-impact call briefing (max 3-4 sentences) for an AI voice calling agent who is about to call the lead.

CRITICAL INSTRUCTIONS ON ROLES & ATTRIBUTION:
1. STRICT ROLE SEPARATION:
   - [CUSTOMER (Buyer Inquiry)]: Represents messages sent by the customer / buyer.
   - [SALES AGENT (Company / Bot Response)]: Represents messages sent by our sales team or automated bot.
2. NEVER CONFUSE SALES PITCHES / QUOTES WITH CUSTOMER'S ACTUAL BUDGET:
   - NEVER attribute prices, budget ranges, amenities, or unit types quoted by the SALES AGENT to the CUSTOMER unless the customer explicitly stated or confirmed them.
   - Example: If the SALES AGENT pitches "We have 2 BHK starting at 72-80 Lakhs", do NOT claim the customer's budget is 72-80 Lakhs. If the customer never explicitly stated their own budget, state: "Customer budget: Unspecified (Agent pitched 72-80 Lakhs)".
3. SUMMARY STRUCTURE:
   - Customer Inquiry & Preferences: What the customer specifically asked for (BHK, location preference, timeline, and customer-stated budget if any).
   - Agent Pitch / Offers: What properties, brochures, or pricing options the agent presented.
   - Current Status & Next Step: The latest stage, pending questions, or objections so the calling agent can seamlessly pick up the conversation.

Be strictly factual, unambiguous, and concise (max 3-4 sentences).`,
                        },
                        {
                          role: "user",
                          content: formattedChat,
                        },
                      ],
                      temperature: 0.2,
                      max_tokens: 350,
                    }),
                  });

                  if (openaiRes.ok) {
                    const aiData = await openaiRes.json();
                    const summaryContent = aiData.choices?.[0]?.message?.content?.trim();
                    if (summaryContent) {
                      whatsapp_chat_summary = summaryContent;
                    }
                  } else {
                    console.error("OpenAI API call returned status:", openaiRes.status);
                    whatsapp_chat_summary = `Recent WhatsApp messages: ${meaningfulMessages.slice(-3).map((m: any) => m.body).join(" | ")}`;
                  }
                } catch (openaiErr) {
                  console.error("Error generating WhatsApp summary via OpenAI:", openaiErr);
                  whatsapp_chat_summary = `Recent WhatsApp messages: ${meaningfulMessages.slice(-3).map((m: any) => m.body).join(" | ")}`;
                }
              } else {
                whatsapp_chat_summary = `Recent WhatsApp messages: ${meaningfulMessages.slice(-3).map((m: any) => m.body).join(" | ")}`;
              }
            }
          }
        } catch (chatErr) {
          console.error("Error querying chat history:", chatErr);
        }
      }

      // Step 3: Retrieve Previous Call Summary (previous_call_summary)
      let previous_call_summary = "No previous call history available.";
      if (targetLead?.id) {
        try {
          const { data: previousCalls } = await supabase
            .from("call_logs")
            .select("summary, transcript, status, created_at")
            .eq("lead_id", targetLead.id)
            .order("created_at", { ascending: false })
            .limit(5);

          if (previousCalls && previousCalls.length > 0) {
            const completedCall = previousCalls.find(
              (c: any) =>
                c.summary &&
                typeof c.summary === "string" &&
                c.summary.trim().length > 0 &&
                !c.summary.toLowerCase().includes("call initiated by agent") &&
                !c.summary.toLowerCase().includes("dispatch failed")
            );

            if (completedCall?.summary) {
              previous_call_summary = completedCall.summary.trim();
            } else if (
              previousCalls[0]?.transcript &&
              Array.isArray(previousCalls[0].transcript) &&
              previousCalls[0].transcript.length > 0
            ) {
              const lastTurns = previousCalls[0].transcript
                .slice(-3)
                .map((t: any) => `${t.role}: ${t.message}`)
                .join(" | ");
              previous_call_summary = `Previous call turns: ${lastTurns}`;
            }
          }
        } catch (callErr) {
          console.error("Error querying previous call history:", callErr);
        }
      }

      // Step 4: Build Dynamic Variables Payload
      const callAgenda = String(targetLead?.custom_variables?.call_agenda || "").trim();
      const dynamicVariables: Record<string, string> = {
        whatsapp_chat_summary: whatsapp_chat_summary,
        previous_call_summary: previous_call_summary,
        client_name: fullName,
        call_agenda: callAgenda, // Always send call_agenda (populated string or "")
      };

      // Map selected CRM Lead Variables (with full_name, first_name, last_name, and safe fallback)
      const mappedKeys: string[] = Array.isArray(elSettings?.mapped_variables)
        ? elSettings.mapped_variables
        : [];

      for (const key of mappedKeys) {
        if (!key || typeof key !== "string") continue;
        const cleanKey = key.trim();
        if (cleanKey === "full_name") {
          dynamicVariables.full_name = fullName;
        } else if (cleanKey === "first_name") {
          dynamicVariables.first_name = firstName;
        } else if (cleanKey === "last_name") {
          dynamicVariables.last_name = lastName;
        } else {
          let val = targetLead?.custom_variables?.[cleanKey] ?? targetLead?.[cleanKey];
          if (
            val === null ||
            val === undefined ||
            String(val).trim() === "" ||
            String(val).trim().toLowerCase() === "null" ||
            String(val).trim().toLowerCase() === "undefined"
          ) {
            val = "Not available";
          }
          dynamicVariables[cleanKey] = String(val).trim();
        }
      }

      let provider = (elSettings?.telephony_provider || "vobiz").toLowerCase().replace(/_/g, "-");
      if (provider === "sip") provider = "sip-trunk";

      // ElevenLabs Outbound API endpoints:
      // - SIP Trunk / Vobiz: https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call
      // - Twilio: https://api.elevenlabs.io/v1/convai/twilio/outbound-call
      // - Generic / Direct Phone Number: https://api.elevenlabs.io/v1/convai/outbound-call
      let candidateEndpoints: string[] = [];
      if (provider === "twilio") {
        candidateEndpoints = [
          "https://api.elevenlabs.io/v1/convai/twilio/outbound-call",
          "https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call",
          "https://api.elevenlabs.io/v1/convai/outbound-call",
        ];
      } else {
        // vobiz, sip-trunk, exotel, etc.
        candidateEndpoints = [
          "https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call",
          "https://api.elevenlabs.io/v1/convai/outbound-call",
        ];
      }

      console.log(`Triggering ElevenLabs call via ${provider} to ${formattedPhone} with Agent ${elSettings?.agent_id}`);
      console.log(`Dynamic variables keys:`, Object.keys(dynamicVariables));

      const callPayload = {
        agent_id: elSettings.agent_id,
        agent_phone_number_id: elSettings.agent_phone_number_id,
        to_number: formattedPhone,
        conversation_initiation_client_data: {
          dynamic_variables: dynamicVariables,
        },
      };

      let elResponse: any = null;
      let elData: any = {};

      for (const endpoint of candidateEndpoints) {
        try {
          elResponse = await fetch(endpoint, {
            method: "POST",
            headers: {
              "xi-api-key": elSettings.api_key,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(callPayload),
          });
          elData = await elResponse.json().catch(() => ({}));

          // If successful (HTTP 200/201/etc and success != false)
          if (elResponse.ok && elData.success !== false) {
            break;
          }

          // If 404 Not Found or provider mismatch, try next candidate
          const errString = JSON.stringify(elData).toLowerCase();
          if (
            elResponse.status === 404 ||
            errString.includes("not found") ||
            errString.includes("not a twilio number") ||
            errString.includes("endpoint")
          ) {
            console.log(`Endpoint ${endpoint} failed (${elResponse.status}). Trying fallback endpoint...`);
            continue;
          }

          // Otherwise it's a specific API rejection (e.g. rate limit, bad payload), break to report error
          break;
        } catch (fetchErr) {
          console.warn(`Fetch error for ${endpoint}:`, fetchErr);
        }
      }

      if (!elResponse.ok || (elData.success === false && elData.message)) {
        const errorReason = elData.detail?.message || 
                            elData.message || 
                            elData.error || 
                            (typeof elData.detail === "string" ? elData.detail : "ElevenLabs outbound call rejected");
        console.error("ElevenLabs Outbound API error:", errorReason, elData);

        // Record failed call log with exact reason for UI display
        const { data: failedLog } = await supabase
          .from("call_logs")
          .insert({
            lead_id: targetLead?.id || null,
            contact_id: targetLead?.contact_id || null,
            elevenlabs_conversation_id: null,
            to_number: formattedPhone,
            status: "failed",
            summary: `Dispatch failed: ${errorReason}`,
            analysis: { 
              error: errorReason,
              raw_error: elData,
              dynamic_variables: dynamicVariables,
              whatsapp_summary: whatsapp_chat_summary,
              previous_call_summary: previous_call_summary,
            },
          })
          .select()
          .single();

        if (targetLead?.id) {
          await supabase
            .from("crm_leads")
            .update({
              call_status: "failed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", targetLead.id);
        }

        // Trigger Follow-up Agent Webhook automatically on call failure
        try {
          await executeFollowupAgentWebhook({
            lead_id: targetLead?.id || undefined,
            phone_number: formattedPhone,
            call_log_id: failedLog?.id,
            trigger_condition: "after_call_finished",
            call_status: "failed",
            call_summary: `Call failed to connect: ${errorReason}`,
            call_duration: 0,
          });
        } catch (fErr) {
          console.error("Follow-up webhook error after failed dispatch:", fErr);
        }

        return { 
          success: false, 
          error: errorReason, 
          call_log: failedLog, 
          details: elData 
        };
      }

      const conversationId = elData.conversation_id || elData.call_id || elData.id;

      // Insert initial in-progress call log
      const { data: callLog } = await supabase
        .from("call_logs")
        .insert({
          lead_id: targetLead?.id || null,
          contact_id: targetLead?.contact_id || null,
          elevenlabs_conversation_id: conversationId,
          to_number: formattedPhone,
          status: "in-progress",
          summary: "Call initiated by agent via ElevenLabs AI",
          analysis: { 
            dynamic_variables: dynamicVariables,
            whatsapp_summary: whatsapp_chat_summary,
            previous_call_summary: previous_call_summary,
          },
        })
        .select()
        .single();

      // Update lead call status and clear single-use call_agenda so future calls send "" if no new agenda was set
      if (targetLead?.id) {
        const leadUpdates: Record<string, any> = {
          call_status: "calling",
          updated_at: new Date().toISOString(),
        };
        if (targetLead.custom_variables?.call_agenda) {
          const updatedCustomVars = { ...targetLead.custom_variables };
          delete updatedCustomVars.call_agenda;
          leadUpdates.custom_variables = updatedCustomVars;
        }
        await supabase
          .from("crm_leads")
          .update(leadUpdates)
          .eq("id", targetLead.id);
      }

      return { 
        success: true, 
        conversation_id: conversationId,
        call_log: callLog,
        dynamic_variables: dynamicVariables,
        meta: elData 
      };
    }

    // Action 6: Trigger ElevenLabs Outbound AI Voice Call
    if (action === "trigger_elevenlabs_call") {
      const { lead_id, phone_number } = body;

      // Fetch ElevenLabs settings
      const { data: elSettings } = await supabase
        .from("elevenlabs_settings")
        .select("*")
        .limit(1)
        .maybeSingle();

      if (!elSettings?.api_key || !elSettings?.agent_id || !elSettings?.agent_phone_number_id) {
        return new Response(JSON.stringify({ 
          error: "ElevenLabs credentials not configured. Please enter API Key, Agent ID, and Phone Number ID in AI Calls settings." 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const callResult = await executeElevenLabsCall(lead_id, phone_number, elSettings);

      return new Response(JSON.stringify(callResult), {
        status: callResult.success ? 200 : 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 6B: Dispatch Due Scheduled Calls (preferred_call_time <= NOW) & Reconcile Orphaned In-Progress Calls
    if (action === "dispatch_due_calls") {
      try {
        await dispatchRequirementAlerts(supabase, metaSettings, autoSettings);
      } catch (alertError) {
        console.error("Pending requirement alert processing failed", alertError);
      }
      const force = body.force ?? false;

      // Sync followup_webhook_url to automation_settings if passed from UI
      if (
        body.followup_webhook_url &&
        typeof body.followup_webhook_url === "string" &&
        body.followup_webhook_url.trim().startsWith("http") &&
        !body.followup_webhook_url.includes("webhook.n8n.cloud/webhook/livmore-followup-ai-agent") &&
        autoSettings?.id &&
        autoSettings.followup_webhook_url !== body.followup_webhook_url.trim()
      ) {
        await supabase
          .from("automation_settings")
          .update({
            followup_webhook_url: body.followup_webhook_url.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", autoSettings.id);
        autoSettings.followup_webhook_url = body.followup_webhook_url.trim();
      }

      // Automatically Dispatch Due 24h Inactivity Follow-ups across all active leads
      const followupDispatchResult = await dispatchDueFollowups({
        webhook_url: body.followup_webhook_url,
        force,
      });

      const { data: elSettings } = await supabase
        .from("elevenlabs_settings")
        .select("*")
        .limit(1)
        .maybeSingle();

      // Reconcile ONLY genuinely orphaned in-progress calls older than 10 minutes where ElevenLabs webhook never fired
      const staleCutoffIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: staleCalls } = await supabase
        .from("call_logs")
        .select("*")
        .eq("status", "in-progress")
        .lte("created_at", staleCutoffIso)
        .limit(5);

      for (const sLog of staleCalls || []) {
        let finalStatus = "failed";
        let durationSecs = sLog.duration_seconds || 0;
        let summary = "Call failed or was not answered by the customer.";

        if (sLog.elevenlabs_conversation_id && elSettings?.api_key) {
          try {
            const convRes = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${sLog.elevenlabs_conversation_id}`, {
              headers: { "xi-api-key": elSettings.api_key },
            });
            if (convRes.ok) {
              const convData = await convRes.json();
              const cStatus = String(convData.status || "").toLowerCase();
              if (cStatus === "in-progress" || cStatus === "processing") {
                continue;
              }
              const metadata = convData.metadata || {};
              const analysis = convData.analysis || {};
              const rawT = Array.isArray(convData.transcript) ? convData.transcript : [];
              const hasUserSpeech = rawT.some((t: any) => t.role === "user" && t.message && String(t.message).trim().length > 0);
              durationSecs = metadata.call_duration_secs || 0;
              const isFailed = cStatus === "failed" || cStatus === "error" || analysis.call_successful === "failure" || (durationSecs === 0 && !hasUserSpeech);
              finalStatus = isFailed ? "failed" : "completed";
              summary = analysis.transcript_summary || analysis.call_summary || analysis.call_summary_title || (isFailed ? "Call failed or went unanswered." : "Call completed");
            }
          } catch {}
        }

        await supabase
          .from("call_logs")
          .update({
            status: finalStatus,
            duration_seconds: durationSecs,
            summary: summary,
            call_ended_at: new Date().toISOString(),
          })
          .eq("id", sLog.id);

        if (sLog.lead_id) {
          await supabase
            .from("crm_leads")
            .update({
              call_status: finalStatus,
              updated_at: new Date().toISOString(),
            })
            .eq("id", sLog.lead_id)
            .eq("call_status", "calling");
        }

        await executeFollowupAgentWebhook({
          lead_id: sLog.lead_id || undefined,
          phone_number: sLog.to_number || undefined,
          call_log_id: sLog.id,
          webhook_url: body.followup_webhook_url,
          trigger_condition: "after_call_finished",
          call_status: finalStatus,
          call_summary: summary,
          call_duration: durationSecs,
        });
      }

      if (!elSettings?.is_auto_calling_enabled && !force) {
        return new Response(JSON.stringify({ 
          success: true, 
          message: "Auto-calling is disabled in settings. 24h follow-ups checked and dispatched.",
          dispatched_calls_count: 0,
          reconciled_stale_calls: (staleCalls || []).length,
          followup_dispatch: followupDispatchResult,
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!elSettings?.api_key || !elSettings?.agent_id || !elSettings?.agent_phone_number_id) {
        return new Response(JSON.stringify({ 
          success: true, 
          error: "ElevenLabs credentials not configured. Cannot dispatch scheduled calls.",
          dispatched_calls_count: 0,
          reconciled_stale_calls: (staleCalls || []).length,
          followup_dispatch: followupDispatchResult,
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const nowIso = new Date().toISOString();

      // Query leads whose preferred_call_time has arrived and are strictly 'pending'
      // Critical Rule: Exactly ONE call attempt. Never retry failed, calling, or completed calls.
      const { data: dueLeads, error: dueErr } = await supabase
        .from("crm_leads")
        .select("id, title, preferred_call_time, call_status, contact:contacts(*)")
        .not("preferred_call_time", "is", null)
        .lte("preferred_call_time", nowIso)
        .eq("call_status", "pending")
        .order("preferred_call_time", { ascending: true })
        .limit(10);

      if (dueErr) {
        return new Response(JSON.stringify({ error: dueErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const dispatchResults = [];
      for (const lead of dueLeads || []) {
        const contact = lead.contact as unknown as { phone_number?: string; name?: string } | null;
        const phone = contact?.phone_number;
        if (!phone) continue;
        // Lock lead status immediately to prevent duplicate runs
        await supabase
          .from("crm_leads")
          .update({
            call_status: "calling",
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id);

        const res = await executeElevenLabsCall(lead.id, phone, elSettings);
        if (!res.success && !res.skipped) {
          // If dispatch failed, ensure status is marked 'failed' so it is NEVER retried automatically
          await supabase
            .from("crm_leads")
            .update({
              call_status: "failed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", lead.id);
        }
        dispatchResults.push({
          lead_id: lead.id,
          title: lead.title || contact?.name,
          phone: phone,
          ...res,
        });
      }

      return new Response(JSON.stringify({
        success: true,
        total_due: (dueLeads || []).length,
        dispatched_count: dispatchResults.filter(r => r.success).length,
        failed_count: dispatchResults.filter(r => !r.success).length,
        reconciled_stale_calls: (staleCalls || []).length,
        followup_dispatch: followupDispatchResult,
        results: dispatchResults,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 7: Test ElevenLabs Connection
    if (action === "test_elevenlabs") {
      const { api_key, agent_id, agent_phone_number_id, telephony_provider } = body;

      if (!api_key || !agent_id) {
        return new Response(JSON.stringify({ error: "Missing API Key or Agent ID" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const elRes = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${agent_id}`, {
        headers: { "xi-api-key": api_key },
      });

      const elData = await elRes.json();

      if (!elRes.ok) {
        return new Response(JSON.stringify({ 
          success: false, 
          error: elData.detail?.message || elData.error || "Failed to verify ElevenLabs Agent" 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let phoneInfo: any = null;
      if (agent_phone_number_id) {
        try {
          const cleanId = String(agent_phone_number_id).trim();
          const phoneRes = await fetch("https://api.elevenlabs.io/v1/convai/phone-numbers", {
            headers: { "xi-api-key": api_key },
          });
          if (phoneRes.ok) {
            const rawPhones = await phoneRes.json();
            const phoneList = Array.isArray(rawPhones) ? rawPhones : (rawPhones?.phone_numbers || []);
            const matched = phoneList.find((p: any) => 
              p.phone_number_id === cleanId || 
              p.phone_number === cleanId || 
              p.id === cleanId
            );
            if (matched) {
              phoneInfo = {
                found: true,
                phone_number: matched.phone_number || matched.label || cleanId,
                provider: matched.provider || matched.telephony_provider || "SIP Trunk / Vobiz",
              };
            } else {
              phoneInfo = {
                found: false,
                note: `ID '${cleanId}' was not found in your ElevenLabs phone numbers list. Please ensure your Vobiz number is registered in ElevenLabs under Telephony / SIP Trunks.`,
              };
            }
          }
        } catch (phoneErr) {
          console.warn("Could not check ElevenLabs phone numbers:", phoneErr);
        }
      }

      return new Response(JSON.stringify({ 
        success: true, 
        agent_name: elData.name || "ElevenLabs Agent Verified",
        phone_info: phoneInfo,
        details: elData 
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 8: Test OpenAI API Connection
    if (action === "test_openai") {
      const { openai_api_key } = body;

      if (!openai_api_key) {
        return new Response(JSON.stringify({ error: "Missing OpenAI API Key" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const oaRes = await fetch("https://api.openai.com/v1/models", {
        headers: { "Authorization": `Bearer ${openai_api_key.trim()}` },
      });

      if (!oaRes.ok) {
        const oaErr = await oaRes.json().catch(() => ({}));
        return new Response(JSON.stringify({ 
          success: false, 
          error: oaErr.error?.message || "Invalid OpenAI API Key or unauthorized" 
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ 
        success: true, 
        message: "OpenAI connection verified successfully! GPT-4o-mini is ready to summarize WhatsApp conversations." 
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 9: On-Demand Conversation Sync with ElevenLabs API
    if (action === "sync_conversation") {
      const conversationId = body.conversation_id;
      if (!conversationId) {
        return new Response(JSON.stringify({ error: "Missing conversation_id" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: elSettings } = await supabase
        .from("elevenlabs_settings")
        .select("api_key")
        .limit(1)
        .maybeSingle();

      if (!elSettings?.api_key) {
        return new Response(JSON.stringify({ error: "ElevenLabs API key not configured" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const convRes = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${conversationId}`, {
        headers: { "xi-api-key": elSettings.api_key },
      });

      if (!convRes.ok) {
        return new Response(JSON.stringify({ error: `ElevenLabs API error: ${convRes.statusText}` }), {
          status: convRes.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const convData = await convRes.json();
      const metadata = convData.metadata || {};
      const analysis = convData.analysis || {};
      const transcript = Array.isArray(convData.transcript)
        ? convData.transcript.map((t: any) => ({ role: t.role, message: t.message, time: t.time_in_call_secs }))
        : [];
      const hasUserSpeech = transcript.some((t: any) => t.role === "user" && t.message && String(t.message).trim().length > 0);
      const durationSecs = metadata.call_duration_secs || 0;
      const isCallFailed =
        convData.status === "failed" ||
        convData.status === "error" ||
        analysis.call_successful === "failure" ||
        (durationSecs === 0 && !hasUserSpeech);
      const status = isCallFailed ? "failed" : "completed";
      const summary = analysis.transcript_summary || analysis.call_summary || analysis.call_summary_title || (isCallFailed ? "Call failed or went unanswered." : "Call completed");
      const summaryTitle = analysis.call_summary_title || "";

      // Extract data points
      const dataCollection = analysis.data_collection_results || {};
      const extractedDataPoints: Record<string, any> = {};
      if (dataCollection && typeof dataCollection === "object") {
        for (const [k, item] of Object.entries(dataCollection)) {
          if (!k || k === "first_inquiry") continue;
          const val = (item && typeof item === "object" && "value" in item) ? (item as any).value : item;
          if (val !== null && val !== undefined && String(val).trim() !== "" && String(val).trim().toLowerCase() !== "null") {
            const cleanVal = typeof val === "string" ? val.trim() : val;
            const normKey = k.trim().toLowerCase().replace(/[\s-]+/g, "_");
            extractedDataPoints[normKey] = cleanVal;
            if (normKey !== k) {
              extractedDataPoints[k] = cleanVal;
            }
          }
        }
      }

      // Audio recording URL
      let recordingUrl = `${supabaseUrl}/storage/v1/object/public/call-recordings/${conversationId}.mp3`;
      try {
        const audioHead = await fetch(recordingUrl, { method: "HEAD" });
        if (!audioHead.ok) {
          const audioRes = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${conversationId}/audio`, {
            headers: { "xi-api-key": elSettings.api_key, "Accept": "audio/mpeg" },
          });
          if (audioRes.ok) {
            const buf = await audioRes.arrayBuffer();
            try {
              const { data: buckets } = await supabase.storage.listBuckets();
              if (!buckets?.some((b: any) => b.name === "call-recordings")) {
                await supabase.storage.createBucket("call-recordings", { public: true });
              }
            } catch {}
            await supabase.storage.from("call-recordings").upload(`${conversationId}.mp3`, buf, { contentType: "audio/mpeg", upsert: true });
          } else {
            recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
          }
        }
      } catch {
        recordingUrl = `${supabaseUrl}/functions/v1/automation-api?action=get_call_audio&conversation_id=${conversationId}`;
      }

      // Update call_logs
      const { data: existingSyncLog } = await supabase
        .from("call_logs")
        .select("*")
        .eq("elevenlabs_conversation_id", conversationId)
        .maybeSingle();

      const { data: updatedLog } = await supabase
        .from("call_logs")
        .update({
          status: status,
          duration_seconds: durationSecs,
          transcript: transcript,
          summary: summary,
          analysis: {
            ...(existingSyncLog?.analysis || {}),
            ...analysis,
            summary_title: summaryTitle,
            extracted_variables: extractedDataPoints,
            data_collection_results: dataCollection,
          },
          recording_url: recordingUrl,
          call_ended_at: new Date().toISOString(),
        })
        .eq("elevenlabs_conversation_id", conversationId)
        .select()
        .maybeSingle();

      // Update CRM lead if linked
      if (updatedLog?.lead_id) {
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
          const parsedCallIso = parseDateToIso(rawCallTime);
          const isGenuineFutureSchedule = parsedCallIso && new Date(parsedCallIso).getTime() > Date.now() + 2 * 60 * 1000;
          if (isGenuineFutureSchedule) {
            leadUpdates.preferred_call_time = parsedCallIso;
            leadUpdates.call_status = "pending"; // Arms the FUTURE scheduled call!
            extractedDataPoints.preferred_call_time = parsedCallIso;
            extractedDataPoints.call_preferred_time = parsedCallIso;
            delete extractedDataPoints.preffered_call_time;

            // Create CRM Task for future scheduled call
            await supabase.from("crm_tasks").insert({
              lead_id: updatedLog.lead_id,
              title: "AI Call: Scheduled Follow-up (ElevenLabs Voice Agent)",
              due_date: parsedCallIso,
              is_completed: false,
            });
          } else {
            // Past or echoed call time from the call that just completed:
            // Never re-arm to 'pending'. Keep call_status as the final call result ('completed' or 'failed').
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

          // Create CRM Task for site visit
          await supabase.from("crm_tasks").insert({
            lead_id: updatedLog.lead_id,
            title: "Site Visit Scheduled",
            due_date: parsedSvIso,
            is_completed: false,
          });
        }

        const stageCandidate = extractedDataPoints.lead_stage || extractedDataPoints.stage || extractedDataPoints.stage_name;
        if (stageCandidate) {
          const matchedStg = await resolveStage(String(stageCandidate));
          if (matchedStg) {
            leadUpdates.stage_id = matchedStg.id;
          }
        }
        if (Object.keys(extractedDataPoints).length > 0) {
          const { data: curLead } = await supabase.from("crm_leads").select("custom_variables").eq("id", updatedLog.lead_id).single();
          leadUpdates.custom_variables = { ...(curLead?.custom_variables || {}), ...extractedDataPoints };
        }
        await supabase.from("crm_leads").update(leadUpdates).eq("id", updatedLog.lead_id);
      }

      // Automatically trigger Follow-up Agent Webhook if not already triggered for this call
      if (updatedLog?.id && updatedLog?.analysis?.followup_webhook_triggered !== true) {
        await executeFollowupAgentWebhook({
          lead_id: updatedLog.lead_id || undefined,
          phone_number: updatedLog.to_number || undefined,
          call_log_id: updatedLog.id,
          trigger_condition: "after_call_finished",
          call_status: status,
          call_summary: summary,
          call_duration: durationSecs,
        });
      }

      return new Response(JSON.stringify({ success: true, log: updatedLog, extracted: extractedDataPoints }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Action 10: Batch Summarize & Retrieve Intelligence for Lead Export
    if (action === "get_leads_chat_summaries" || action === "export_leads_summary") {
      const leadIds: string[] = Array.isArray(body.lead_ids) ? body.lead_ids : [];
      const forceRefresh: boolean = body.force_refresh === true;

      if (leadIds.length === 0) {
        return new Response(JSON.stringify({ success: true, summaries: {} }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // 1. Fetch leads
      const { data: leadsData } = await supabase
        .from("crm_leads")
        .select(`
          id,
          title,
          configuration,
          budget,
          preferred_location,
          call_status,
          custom_variables,
          created_at,
          contact_id,
          contacts (
            id,
            name,
            phone_number
          )
        `)
        .in("id", leadIds);

      // 2. Fetch call logs for these leads
      const { data: allCallLogs } = await supabase
        .from("call_logs")
        .select("id, lead_id, contact_id, status, duration_seconds, summary, created_at")
        .in("lead_id", leadIds)
        .order("created_at", { ascending: false });

      const latestCallsByLead: Record<string, any> = {};
      for (const call of allCallLogs || []) {
        if (call.lead_id && !latestCallsByLead[call.lead_id]) {
          latestCallsByLead[call.lead_id] = call;
        }
      }

      // 3. Get contact IDs to fetch messages
      const contactIds = (leadsData || [])
        .map((l: any) => l.contact_id)
        .filter(Boolean);

      const messagesByContact: Record<string, any[]> = {};
      if (contactIds.length > 0) {
        const { data: messages } = await supabase
          .from("messages")
          .select("id, contact_id, direction, sender_type, body, created_at")
          .in("contact_id", contactIds)
          .order("created_at", { ascending: true });

        for (const msg of messages || []) {
          if (!messagesByContact[msg.contact_id]) {
            messagesByContact[msg.contact_id] = [];
          }
          messagesByContact[msg.contact_id].push(msg);
        }
      }

      // 4. Get OpenAI API Key
      const { data: elSettings } = await supabase
        .from("elevenlabs_settings")
        .select("openai_api_key")
        .limit(1)
        .maybeSingle();

      const openaiApiKey = (elSettings?.openai_api_key || Deno.env.get("OPENAI_API_KEY") || "").trim();

      // 5. Process each lead
      const summaries: Record<string, {
        is_collected: boolean;
        chat_summary: string;
        call_status: string;
        call_summary: string;
        requirement: string;
      }> = {};

      const leadsToUpdateInDb: { id: string; custom_variables: any }[] = [];

      for (const lead of leadsData || []) {
        const cId = lead.contact_id;
        const chatMsgs = (cId && messagesByContact[cId]) || [];

        // Call details
        const latestCall = latestCallsByLead[lead.id];
        let callStatusText = "Not Initiated";
        let callSummaryText = "No call records";

        if (latestCall) {
          const duration = latestCall.duration_seconds
            ? `${Math.floor(latestCall.duration_seconds / 60)}m ${latestCall.duration_seconds % 60}s`
            : "0s";
          callStatusText = latestCall.status ? latestCall.status.toUpperCase() : "UNKNOWN";
          callSummaryText = `[${callStatusText} - ${duration}] ${latestCall.summary || "Call logged"}`;
        }

        // Requirement string
        const customVars = lead.custom_variables || {};
        const reqParts: string[] = [];
        if (lead.configuration) reqParts.push(lead.configuration);
        if (lead.budget) reqParts.push(`Budget: ${lead.budget}`);
        if (lead.preferred_location) reqParts.push(`Loc: ${lead.preferred_location}`);
        if (customVars.requirement && !reqParts.includes(customVars.requirement)) {
          reqParts.push(customVars.requirement);
        }
        const requirementText = reqParts.join(" | ") || customVars.call_agenda || "Unspecified";

        // Filter messages
        const meaningfulMsgs = chatMsgs.filter((m: any) => m.body && String(m.body).trim().length > 0);
        const inboundMsgs = meaningfulMsgs.filter((m: any) => m.direction === "inbound" || m.sender_type === "contact");

        let isCollected = false;
        let chatSummary = "";

        if (meaningfulMsgs.length === 0) {
          isCollected = false;
          chatSummary = "No WhatsApp conversation history.";
        } else if (inboundMsgs.length === 0) {
          isCollected = false;
          const lastMsg = meaningfulMsgs[meaningfulMsgs.length - 1];
          const sentDate = lastMsg.created_at ? new Date(lastMsg.created_at).toLocaleDateString("en-IN") : "recently";
          chatSummary = `No customer response yet (Outbound message sent on ${sentDate}).`;
        } else {
          isCollected = true;

          const cachedSummary = customVars.chat_summary;
          const cachedAt = customVars.chat_summary_at;
          const lastInboundAt = inboundMsgs[inboundMsgs.length - 1]?.created_at;

          if (!forceRefresh && cachedSummary && cachedAt && lastInboundAt && new Date(cachedAt) >= new Date(lastInboundAt)) {
            chatSummary = cachedSummary;
          } else if (openaiApiKey) {
            try {
              const formattedChat = meaningfulMsgs.slice(-25).map((m: any) => {
                const isCustomer = m.direction === "inbound" || m.sender_type === "contact";
                return `[${isCustomer ? "CUSTOMER" : "AGENT"}]: ${m.body.trim()}`;
              }).join("\n");

              const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
                method: "POST",
                headers: {
                  "Authorization": `Bearer ${openaiApiKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  model: "gpt-4o-mini",
                  messages: [
                    {
                      role: "system",
                      content: "You are an expert real estate sales analyst. Summarize this WhatsApp chat in 2-3 concise, clear sentences. Focus on: 1) What property/configuration the customer wants, 2) Their stated budget/timeline if any, and 3) Next step or current status. Never make up details not present in the chat."
                    },
                    {
                      role: "user",
                      content: formattedChat
                    }
                  ],
                  temperature: 0.2,
                  max_tokens: 200,
                }),
              });

              if (aiRes.ok) {
                const aiJson = await aiRes.json();
                const generated = aiJson.choices?.[0]?.message?.content?.trim();
                if (generated) {
                  chatSummary = generated;
                  leadsToUpdateInDb.push({
                    id: lead.id,
                    custom_variables: {
                      ...customVars,
                      chat_summary: generated,
                      chat_summary_at: new Date().toISOString(),
                      is_collected: true,
                    }
                  });
                }
              }
            } catch (aiErr) {
              console.error("OpenAI summarization error:", aiErr);
            }
          }

          if (!chatSummary) {
            const lastCust = inboundMsgs[inboundMsgs.length - 1]?.body?.trim() || "";
            chatSummary = `Customer active. Latest message: "${lastCust.substring(0, 120)}"`;
          }
        }

        summaries[lead.id] = {
          is_collected: isCollected,
          chat_summary: chatSummary,
          call_status: callStatusText,
          call_summary: callSummaryText,
          requirement: requirementText,
        };
      }

      // Persist in background
      if (leadsToUpdateInDb.length > 0) {
        for (const item of leadsToUpdateInDb) {
          try {
            await supabase
              .from("crm_leads")
              .update({ custom_variables: item.custom_variables, updated_at: new Date().toISOString() })
              .eq("id", item.id);
          } catch {}
        }
      }

      return new Response(JSON.stringify({ success: true, summaries }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Internal Error";
    return new Response(JSON.stringify({ error: errorMsg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
